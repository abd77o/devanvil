import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  importHarArchive,
  importHttpFile,
  importPostmanCollection,
  MAX_HAR_BYTES,
  type RequestAssertion,
  type RequestExtraction,
  type SavedApiRequest,
} from '../../core/importers.js';
import { formatRunReportAsJunitXml, runCollection } from '../../core/runner.js';
import { safeJsonParse } from '../../core/security.js';
import {
  asOptionalNumber,
  asOptionalString,
  asString,
  asStringMap,
  readJsonBody,
  resolveHttpProcessEnv,
  sendJson,
  type RouteContext,
} from '../http-utils.js';

export async function handleWorkspaceAndPluginRoutes(
  method: string,
  pathname: string,
  req: IncomingMessage,
  res: ServerResponse,
  ctx: RouteContext,
): Promise<boolean> {
  const { denyIframe, allowPrivateProxy, mockStore, workspaceStore, pluginLoader } = ctx;

  // Zero-Trust Sandboxed Local Plugins (~/.devanvil/plugins) — Worker Thread + VM isolation + CRUD
  if (method === 'GET' && pathname === '/api/plugins') {
    sendJson(
      res,
      200,
      {
        pluginsDir: pluginLoader.getPluginsDir(),
        isolation: 'worker_threads+vm',
        plugins: pluginLoader.listPlugins(),
      },
      denyIframe,
    );
    return true;
  }
  if (method === 'POST' && pathname === '/api/plugins/scaffold') {
    const body = await readJsonBody(req);
    const created = pluginLoader.scaffoldPlugin(asString(body.id));
    sendJson(res, 201, { created, plugins: pluginLoader.listPlugins() }, denyIframe);
    return true;
  }
  const pluginRunMatch = /^\/api\/plugins\/([^/]+)\/run$/.exec(pathname);
  if (method === 'POST' && pluginRunMatch) {
    let pluginId: string;
    try {
      pluginId = decodeURIComponent(pluginRunMatch[1]!);
    } catch {
      sendJson(res, 400, { error: 'Malformed plugin id' }, denyIframe);
      return true;
    }
    const body = await readJsonBody(req);
    const opts =
      body.options && typeof body.options === 'object' && !Array.isArray(body.options)
        ? (body.options as Record<string, unknown>)
        : {};
    const result = await pluginLoader.runPluginAsync(
      pluginId,
      asString(body.input),
      opts,
      asOptionalNumber(body.timeoutMs),
    );
    sendJson(res, 200, result, denyIframe);
    return true;
  }
  const pluginSourceMatch = /^\/api\/plugins\/([^/]+)\/source$/.exec(pathname);
  if (pluginSourceMatch) {
    let pluginId: string;
    try {
      pluginId = decodeURIComponent(pluginSourceMatch[1]!);
    } catch {
      sendJson(res, 400, { error: 'Malformed plugin id' }, denyIframe);
      return true;
    }
    if (method === 'GET') {
      sendJson(res, 200, pluginLoader.readPluginSource(pluginId), denyIframe);
      return true;
    }
    if (method === 'PUT' || method === 'POST') {
      const body = await readJsonBody(req);
      sendJson(res, 200, pluginLoader.savePluginSource(pluginId, asString(body.code)), denyIframe);
      return true;
    }
  }
  const pluginItemMatch = /^\/api\/plugins\/([^/]+)$/.exec(pathname);
  if (method === 'DELETE' && pluginItemMatch) {
    let pluginId: string;
    try {
      pluginId = decodeURIComponent(pluginItemMatch[1]!);
    } catch {
      sendJson(res, 400, { error: 'Malformed plugin id' }, denyIframe);
      return true;
    }
    const deleted = pluginLoader.deletePlugin(pluginId);
    sendJson(res, deleted ? 200 : 404, { deleted, plugins: pluginLoader.listPlugins() }, denyIframe);
    return true;
  }

  // Git-Native Workspace, Environments, Collections & Importers
  if (method === 'GET' && pathname === '/api/workspace') {
    sendJson(
      res,
      200,
      {
        persistent: workspaceStore.isPersistent(),
        filePath: workspaceStore.getFilePath() ?? null,
        localOverridesPath: workspaceStore.getLocalOverridesPath() ?? null,
        secretWarnings: workspaceStore.auditWorkspaceSecrets(),
        workspace: workspaceStore.getSnapshot(mockStore.list()),
      },
      denyIframe,
    );
    return true;
  }
  if (method === 'POST' && pathname === '/api/workspace/export-encrypted') {
    const body = await readJsonBody(req);
    const bundle = workspaceStore.exportEncryptedBundle(asString(body.passphrase), mockStore.list());
    sendJson(res, 200, { bundle }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/workspace/import-encrypted') {
    const body = await readJsonBody(req);
    const raw = typeof body.bundle === 'string' ? body.bundle : JSON.stringify(body.bundle ?? {});
    const loaded = workspaceStore.importEncryptedBundle(raw, asString(body.passphrase));
    if (loaded.mockRoutes.length > 0) {
      mockStore.importRoutes(loaded.mockRoutes, Boolean(body.replaceMocks));
    }
    await workspaceStore.flushAsync();
    sendJson(
      res,
      200,
      {
        workspace: workspaceStore.getSnapshot(mockStore.list()),
        secretWarnings: workspaceStore.auditWorkspaceSecrets(),
      },
      denyIframe,
    );
    return true;
  }
  if (method === 'POST' && pathname === '/api/workspace/run') {
    const body = await readJsonBody(req);
    const snap = workspaceStore.getSnapshot(mockStore.list());
    const colId = asOptionalString(body.collectionId);
    const col = colId ? snap.collections.find((c) => c.id === colId || c.name === colId) : snap.collections[0];
    if (!col) {
      sendJson(res, 404, { error: 'Collection not found in workspace' }, denyIframe);
      return true;
    }
    const envId = asOptionalString(body.environmentId);
    const activeEnv = envId
      ? snap.environments.find((e) => e.id === envId || e.name === envId)
      : workspaceStore.getActiveEnvironment();
    const report = await runCollection(col, {
      environmentName: activeEnv?.name,
      variables: activeEnv?.variables ?? {},
      processEnv: resolveHttpProcessEnv(ctx),
      allowPrivate: allowPrivateProxy,
      timeoutMs: asOptionalNumber(body.timeoutMs),
      stopOnFailure: Boolean(body.stopOnFailure),
    });
    sendJson(
      res,
      200,
      {
        report,
        ...(body.includeJunit === true ? { junitXml: formatRunReportAsJunitXml(report) } : {}),
      },
      denyIframe,
    );
    return true;
  }
  if (method === 'POST' && pathname === '/api/workspace/import') {
    const body = await readJsonBody(req);
    const raw = typeof body.json === 'string' ? body.json : JSON.stringify(body.workspace ?? body);
    const loaded = workspaceStore.importWorkspaceJson(raw);
    if (loaded.mockRoutes.length > 0) {
      mockStore.importRoutes(loaded.mockRoutes, Boolean(body.replaceMocks));
    }
    await workspaceStore.flushAsync();
    sendJson(
      res,
      200,
      {
        workspace: workspaceStore.getSnapshot(mockStore.list()),
        secretWarnings: workspaceStore.auditWorkspaceSecrets(),
      },
      denyIframe,
    );
    return true;
  }
  if (method === 'POST' && pathname === '/api/workspace/environments') {
    const body = await readJsonBody(req);
    const env = workspaceStore.upsertEnvironment({
      id: asOptionalString(body.id),
      name: asString(body.name),
      variables: asStringMap(body.variables) ?? {},
    });
    await workspaceStore.flushAsync();
    sendJson(
      res,
      201,
      {
        environment: env,
        workspace: workspaceStore.getSnapshot(mockStore.list()),
        secretWarnings: workspaceStore.auditWorkspaceSecrets(),
      },
      denyIframe,
    );
    return true;
  }
  if (method === 'POST' && pathname === '/api/workspace/environments/active') {
    const body = await readJsonBody(req);
    const env = workspaceStore.setActiveEnvironment(asString(body.id));
    await workspaceStore.flushAsync();
    sendJson(res, 200, { activeEnvironment: env }, denyIframe);
    return true;
  }
  if (method === 'DELETE' && pathname.startsWith('/api/workspace/environments/')) {
    let id: string;
    try {
      id = decodeURIComponent(pathname.slice('/api/workspace/environments/'.length));
    } catch {
      sendJson(res, 400, { error: 'Malformed environment id' }, denyIframe);
      return true;
    }
    const deleted = workspaceStore.deleteEnvironment(id);
    if (deleted) await workspaceStore.flushAsync();
    sendJson(res, deleted ? 200 : 404, { deleted }, denyIframe);
    return true;
  }

  // Update or delete a single request inside a collection (Assertions & Request Chaining editor!)
  const reqItemMatch = /^\/api\/workspace\/collections\/([^/]+)\/requests\/([^/]+)$/.exec(pathname);
  if (reqItemMatch) {
    let colId: string;
    let reqId: string;
    try {
      colId = decodeURIComponent(reqItemMatch[1]!);
      reqId = decodeURIComponent(reqItemMatch[2]!);
    } catch {
      sendJson(res, 400, { error: 'Malformed collection or request id' }, denyIframe);
      return true;
    }
    if (method === 'PUT' || method === 'PATCH') {
      const body = await readJsonBody(req);
      const updated = workspaceStore.updateRequestInCollection(colId, reqId, {
        name: asOptionalString(body.name),
        method: asOptionalString(body.method),
        url: asOptionalString(body.url),
        headers: body.headers ? asStringMap(body.headers) : undefined,
        body: typeof body.body === 'string' ? body.body : undefined,
        notes: asOptionalString(body.notes),
        assertions: Array.isArray(body.assertions) ? (body.assertions as RequestAssertion[]) : undefined,
        extract: Array.isArray(body.extract) ? (body.extract as RequestExtraction[]) : undefined,
      });
      await workspaceStore.flushAsync();
      sendJson(
        res,
        200,
        { request: updated, workspace: workspaceStore.getSnapshot(mockStore.list()) },
        denyIframe,
      );
      return true;
    }
    if (method === 'DELETE') {
      const deleted = workspaceStore.deleteRequestFromCollection(colId, reqId);
      if (deleted) await workspaceStore.flushAsync();
      sendJson(
        res,
        deleted ? 200 : 404,
        { deleted, workspace: workspaceStore.getSnapshot(mockStore.list()) },
        denyIframe,
      );
      return true;
    }
  }

  if (method === 'POST' && pathname === '/api/workspace/collections') {
    const body = await readJsonBody(req);
    if (body.request && typeof body.request === 'object') {
      const r = body.request as Record<string, unknown>;
      const saved = workspaceStore.saveRequestToCollection(asOptionalString(body.collectionId), {
        name: asString(r.name, `${asString(r.method, 'GET')} ${asString(r.url)}`),
        method: asString(r.method, 'GET'),
        url: asString(r.url),
        headers: asStringMap(r.headers) ?? {},
        body: asOptionalString(r.body),
        assertions: Array.isArray(r.assertions) ? (r.assertions as RequestAssertion[]) : undefined,
        extract: Array.isArray(r.extract) ? (r.extract as RequestExtraction[]) : undefined,
      });
      await workspaceStore.flushAsync();
      sendJson(res, 201, { request: saved, workspace: workspaceStore.getSnapshot(mockStore.list()) }, denyIframe);
      return true;
    }
    const col = workspaceStore.addCollection(
      asString(body.name, 'New Collection'),
      Array.isArray(body.requests) ? (body.requests as SavedApiRequest[]) : [],
    );
    await workspaceStore.flushAsync();
    sendJson(res, 201, { collection: col, workspace: workspaceStore.getSnapshot(mockStore.list()) }, denyIframe);
    return true;
  }
  if (method === 'DELETE' && pathname.startsWith('/api/workspace/collections/')) {
    let id: string;
    try {
      id = decodeURIComponent(pathname.slice('/api/workspace/collections/'.length));
    } catch {
      sendJson(res, 400, { error: 'Malformed collection id' }, denyIframe);
      return true;
    }
    const deleted = workspaceStore.deleteCollection(id);
    if (deleted) await workspaceStore.flushAsync();
    sendJson(res, deleted ? 200 : 404, { deleted }, denyIframe);
    return true;
  }
  if (method === 'POST' && pathname === '/api/import/collection') {
    const body = await readJsonBody(req, MAX_HAR_BYTES + 1024 * 1024);
    const raw = asString(body.input);
    const fmt = asString(body.format, 'auto').toLowerCase();
    let imported;
    if (fmt === 'postman') imported = importPostmanCollection(raw);
    else if (fmt === 'har') imported = importHarArchive(raw);
    else if (fmt === 'http') imported = importHttpFile(raw);
    else {
      const trimmed = raw.trim();
      if (trimmed.startsWith('{')) {
        const probe = safeJsonParse<Record<string, unknown>>(trimmed, MAX_HAR_BYTES);
        imported = probe && 'log' in probe ? importHarArchive(trimmed) : importPostmanCollection(trimmed);
      } else {
        imported = importHttpFile(trimmed);
      }
    }
    const collection = workspaceStore.addCollection(imported.collectionName, imported.requests);
    let mountedMocksCount = 0;
    if (body.mountMocks === true && imported.mockRoutes.length > 0) {
      const mounted = mockStore.importRoutes(imported.mockRoutes, false);
      mountedMocksCount = mounted.length;
      workspaceStore.syncMocksAndPersist(mockStore.list());
    }
    await workspaceStore.flushAsync();
    sendJson(
      res,
      201,
      {
        format: imported.format,
        collection,
        importedRequestsCount: imported.requests.length,
        availableMocksCount: imported.mockRoutes.length,
        mountedMocksCount,
        warnings: imported.warnings,
      },
      denyIframe,
    );
    return true;
  }

  return false;
}
