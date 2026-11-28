import { safeJsonParse } from './security.js';

export interface ExplainPlanNode {
  id: number;
  nodeType: string;
  relation?: string;
  indexName?: string;
  startupCost?: number;
  totalCost?: number;
  planRows?: number;
  actualRows?: number;
  actualLoops: number;
  inclusiveTimeMs: number;
  exclusiveTimeMs: number;
  percentOfTotal: number;
  filter?: string;
  rowsRemovedByFilter?: number;
  sortMethod?: string;
  sharedHitBlocks?: number;
  sharedReadBlocks?: number;
  warnings: string[];
  children: ExplainPlanNode[];
}

export interface ExplainInsight {
  severity: 'critical' | 'warning' | 'info';
  nodeId: number;
  nodeType: string;
  title: string;
  detail: string;
  recommendation: string;
}

export interface SqlExplainReport {
  engine: 'postgres-json' | 'sqlite-plan';
  planningTimeMs?: number;
  executionTimeMs: number;
  totalNodes: number;
  maxDepth: number;
  root: ExplainPlanNode;
  hottestNodes: Array<{ id: number; nodeType: string; relation?: string; exclusiveTimeMs: number; percentOfTotal: number }>;
  insights: ExplainInsight[];
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

function parsePostgresJsonExplain(raw: string): SqlExplainReport {
  const parsed = safeJsonParse<unknown>(raw);
  const top = Array.isArray(parsed) ? (parsed[0] as Record<string, unknown> | undefined) : (parsed as Record<string, unknown>);
  if (!top || typeof top !== 'object') {
    throw new Error('Expected PostgreSQL EXPLAIN (FORMAT JSON) object or array');
  }
  const rootRaw = (top.Plan && typeof top.Plan === 'object' ? top.Plan : top) as Record<string, unknown>;
  if (typeof rootRaw['Node Type'] !== 'string') {
    throw new Error('Missing PostgreSQL "Node Type" field in EXPLAIN JSON');
  }

  let nextId = 1;
  let maxDepth = 0;
  const flatNodes: ExplainPlanNode[] = [];
  const insights: ExplainInsight[] = [];

  function walk(rawNode: Record<string, unknown>, depth: number): ExplainPlanNode {
    if (depth > 32) throw new Error('EXPLAIN plan nesting exceeds 32-level safety limit');
    if (depth > maxDepth) maxDepth = depth;

    const id = nextId++;
    const nodeType = String(rawNode['Node Type'] ?? 'Unknown');
    const relation = str(rawNode['Relation Name']);
    const indexName = str(rawNode['Index Name']);
    const loops = Math.max(num(rawNode['Actual Loops']) ?? 1, 1);
    const totalTimePerLoop = num(rawNode['Actual Total Time']);
    const inclusiveTimeMs =
      totalTimePerLoop !== undefined ? Math.round(totalTimePerLoop * loops * 1000) / 1000 : 0;

    const childRawList = Array.isArray(rawNode.Plans) ? (rawNode.Plans as Array<Record<string, unknown>>) : [];
    const children = childRawList.map((c) => walk(c, depth + 1));

    const childrenInclusive = children.reduce((acc, ch) => acc + ch.inclusiveTimeMs, 0);
    const exclusiveTimeMs = Math.max(0, Math.round((inclusiveTimeMs - childrenInclusive) * 1000) / 1000);

    const planRows = num(rawNode['Plan Rows']);
    const actualRows = num(rawNode['Actual Rows']);
    const rowsRemoved = num(rawNode['Rows Removed by Filter']);
    const sortMethod = str(rawNode['Sort Method']);
    const filter = str(rawNode['Filter']) ?? str(rawNode['Index Cond']) ?? str(rawNode['Hash Cond']);
    const warnings: string[] = [];

    // Automated bottleneck & anti-pattern rules
    if (nodeType === 'Seq Scan' && ((actualRows ?? 0) >= 1000 || (rowsRemoved ?? 0) >= 500)) {
      const msg = `Sequential Scan on "${relation ?? 'table'}" scanned ${(actualRows ?? 0) + (rowsRemoved ?? 0)} rows`;
      warnings.push(msg);
      insights.push({
        severity: 'critical',
        nodeId: id,
        nodeType,
        title: `Full Table Sequential Scan on ${relation ?? 'table'}`,
        detail: `${msg}${rowsRemoved ? ` (${rowsRemoved} discarded by filter)` : ''}.`,
        recommendation: filter
          ? `Add a B-Tree or GIN index matching filter: ${filter}`
          : `Consider adding an index on frequently filtered columns of "${relation ?? 'table'}".`,
      });
    }

    if (sortMethod && /disk/i.test(sortMethod)) {
      const msg = `Sort spilled to disk (${sortMethod})`;
      warnings.push(msg);
      insights.push({
        severity: 'critical',
        nodeId: id,
        nodeType,
        title: 'Sort Spilled to Disk',
        detail: `${msg} — disk I/O severely degrades latency.`,
        recommendation: 'Increase session work_mem or add an index matching the ORDER BY clause.',
      });
    }

    if (planRows !== undefined && actualRows !== undefined && planRows > 0 && actualRows > 0) {
      const ratio = Math.max(actualRows / planRows, planRows / actualRows);
      if (ratio >= 10 && Math.max(actualRows, planRows) >= 100) {
        const msg = `Row estimate off by ${ratio.toFixed(1)}x (planned ${planRows}, actual ${actualRows})`;
        warnings.push(msg);
        insights.push({
          severity: 'warning',
          nodeId: id,
          nodeType,
          title: 'Severe Planner Cardinality Misestimate',
          detail: msg,
          recommendation: `Run ANALYZE ${relation ?? '<table>'} or create extended statistics (CREATE STATISTICS).`,
        });
      }
    }

    if (nodeType === 'Nested Loop' && loops >= 100) {
      const msg = `Nested Loop executed ${loops} iterations`;
      warnings.push(msg);
      insights.push({
        severity: 'warning',
        nodeId: id,
        nodeType,
        title: 'High Nested Loop Iteration Count',
        detail: `${msg} (${inclusiveTimeMs}ms inclusive).`,
        recommendation: 'Ensure join keys are indexed or check if Hash/Merge Join is preferable.',
      });
    }

    const node: ExplainPlanNode = {
      id,
      nodeType,
      relation,
      indexName,
      startupCost: num(rawNode['Startup Cost']),
      totalCost: num(rawNode['Total Cost']),
      planRows,
      actualRows,
      actualLoops: loops,
      inclusiveTimeMs,
      exclusiveTimeMs,
      percentOfTotal: 0,
      filter,
      rowsRemovedByFilter: rowsRemoved,
      sortMethod,
      sharedHitBlocks: num(rawNode['Shared Hit Blocks']),
      sharedReadBlocks: num(rawNode['Shared Read Blocks']),
      warnings,
      children,
    };
    flatNodes.push(node);
    return node;
  }

  const root = walk(rootRaw, 1);
  const executionTimeMs = num(top['Execution Time']) ?? root.inclusiveTimeMs;
  const denom = executionTimeMs > 0 ? executionTimeMs : root.inclusiveTimeMs > 0 ? root.inclusiveTimeMs : 1;

  for (const n of flatNodes) {
    n.percentOfTotal = Math.min(100, Math.round((n.exclusiveTimeMs / denom) * 1000) / 10);
  }

  const hottestNodes = [...flatNodes]
    .sort((a, b) => b.exclusiveTimeMs - a.exclusiveTimeMs)
    .slice(0, 5)
    .map((n) => ({
      id: n.id,
      nodeType: n.nodeType,
      relation: n.relation,
      exclusiveTimeMs: n.exclusiveTimeMs,
      percentOfTotal: n.percentOfTotal,
    }));

  if (insights.length === 0) {
    insights.push({
      severity: 'info',
      nodeId: root.id,
      nodeType: root.nodeType,
      title: 'No Critical Anti-Patterns Detected',
      detail: `Analyzed ${flatNodes.length} plan node(s) (${executionTimeMs}ms total execution).`,
      recommendation: 'Query plan looks healthy — review hottest nodes if further tuning is required.',
    });
  }

  return {
    engine: 'postgres-json',
    planningTimeMs: num(top['Planning Time']),
    executionTimeMs,
    totalNodes: flatNodes.length,
    maxDepth,
    root,
    hottestNodes,
    insights,
  };
}

function parseSqliteTextExplain(raw: string): SqlExplainReport {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^QUERY PLAN$/i.test(l));
  if (lines.length === 0) {
    throw new Error('Empty SQLite EXPLAIN QUERY PLAN input');
  }

  const insights: ExplainInsight[] = [];
  const children: ExplainPlanNode[] = lines.map((line, idx) => {
    const id = idx + 2;
    const clean = line.replace(/^[`|\-\s]+/, '').trim();
    const scanMatch = clean.match(/\bSCAN\s+(?:TABLE\s+)?([A-Za-z0-9_."]+)/i);
    const warnings: string[] = [];
    if (scanMatch && !/USING (?:COVERING )?INDEX/i.test(clean)) {
      const tbl = scanMatch[1]!;
      warnings.push(`Full table SCAN on ${tbl} without index`);
      insights.push({
        severity: 'critical',
        nodeId: id,
        nodeType: 'SCAN',
        title: `SQLite Full Table Scan on ${tbl}`,
        detail: clean,
        recommendation: `Create an index covering WHERE / JOIN / ORDER BY columns on ${tbl}.`,
      });
    }
    if (/USE TEMP B-TREE FOR ORDER BY/i.test(clean)) {
      warnings.push('Temp B-Tree created for ORDER BY');
      insights.push({
        severity: 'warning',
        nodeId: id,
        nodeType: 'TEMP B-TREE',
        title: 'Temporary B-Tree Sort for ORDER BY',
        detail: clean,
        recommendation: 'Add a composite index matching the ORDER BY column order to avoid temp sorting.',
      });
    }
    return {
      id,
      nodeType: clean.split(/\s+/).slice(0, 2).join(' ') || 'STEP',
      relation: scanMatch?.[1],
      filter: clean,
      actualLoops: 1,
      inclusiveTimeMs: 0,
      exclusiveTimeMs: 0,
      percentOfTotal: Math.round((100 / lines.length) * 10) / 10,
      warnings,
      children: [],
    };
  });

  const root: ExplainPlanNode = {
    id: 1,
    nodeType: 'SQLite Query Plan',
    actualLoops: 1,
    inclusiveTimeMs: 0,
    exclusiveTimeMs: 0,
    percentOfTotal: 100,
    warnings: [],
    children,
  };

  if (insights.length === 0) {
    insights.push({
      severity: 'info',
      nodeId: 1,
      nodeType: 'SQLite Query Plan',
      title: 'Index-Backed Plan',
      detail: `Analyzed ${children.length} SQLite plan step(s) with no unindexed full table scans.`,
      recommendation: 'Plan uses indexes cleanly.',
    });
  }

  return {
    engine: 'sqlite-plan',
    executionTimeMs: 0,
    totalNodes: children.length + 1,
    maxDepth: 2,
    root,
    hottestNodes: children.slice(0, 5).map((n) => ({
      id: n.id,
      nodeType: n.nodeType,
      relation: n.relation,
      exclusiveTimeMs: 0,
      percentOfTotal: n.percentOfTotal,
    })),
    insights,
  };
}

/**
 * Parses PostgreSQL `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` or SQLite `EXPLAIN QUERY PLAN`
 * into a structured execution tree with exclusive node times and automated optimization insights.
 */
export function analyzeSqlExplain(input: string): SqlExplainReport {
  const trimmed = input.trim();
  if (!trimmed) throw new Error('SQL EXPLAIN output is required');
  if (trimmed.length > 1_000_000) throw new Error('EXPLAIN input exceeds 1 MB safety limit');
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    return parsePostgresJsonExplain(trimmed);
  }
  return parseSqliteTextExplain(trimmed);
}
