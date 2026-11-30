(function () {
  'use strict';
  const { h, api, toast, copyText, registerTool } = window.DevAnvil;

  // ───────────────────────────────────────────────────────────────────────────
  // 3. JWT Studio (Decode, Security Audit, Sign & Verify)
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'jwt-studio',
    group: 'Security & Identity',
    name: 'JWT Studio',
    icon: '🔐',
    subtitle: 'Inspect, security-audit, sign & verify HS/RS/ES 256/384/512 JWTs',
    keywords: ['jwt', 'token', 'oauth', 'auth', 'hs256', 'rs256', 'rs384', 'rs512', 'es256', 'es384', 'es512', 'verify', 'sign'],
    render(root) {
      const tokenInput = h('textarea', { rows: 4, placeholder: 'Paste JWT (header.payload.signature) or generate one below…' });
      const algSel = h(
        'select',
        { style: { width: '120px' } },
        ['HS256', 'HS384', 'HS512', 'RS256', 'RS384', 'RS512', 'ES256', 'ES384', 'ES512'].map((a) => h('option', { value: a }, a)),
      );
      const secretInput = h('textarea', {
        rows: 3,
        value: 'devanvil-super-secret-signing-key-2026',
        placeholder: 'HMAC secret or PEM private/public key',
      });
      const payloadInput = h('textarea', {
        rows: 6,
        value: JSON.stringify({ sub: 'usr_019374f1', name: 'Ada Lovelace', role: 'admin', scope: 'read:api write:api' }, null, 2),
      });
      const ttlInput = h('input', { type: 'number', value: '3600', min: '0', style: { width: '110px' } });

      const verifyBanner = h('div', {});
      const auditBox = h('div', { class: 'stack' });
      const headerPre = h('pre', { class: 'code-box' }, '{}');
      const payloadPre = h('pre', { class: 'code-box' }, '{}');

      function renderDecoded(decoded) {
        headerPre.textContent = JSON.stringify(decoded.header, null, 2);
        payloadPre.textContent = JSON.stringify({ ...decoded.payload, _timestamps: decoded.timestamps }, null, 2);
        auditBox.textContent = '';
        for (const f of decoded.audit || []) {
          auditBox.appendChild(
            h(
              'div',
              { class: `finding ${f.severity}` },
              h('span', { class: 'mono', style: { fontWeight: '700' } }, `[${f.code}]`),
              h('span', {}, f.message),
            ),
          );
        }
      }

      async function doDecode() {
        try {
          const decoded = await api('/api/jwt/decode', { body: { token: tokenInput.value } });
          renderDecoded(decoded);
          verifyBanner.textContent = '';
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      async function doSign() {
        try {
          const payload = JSON.parse(payloadInput.value);
          const res = await api('/api/jwt/sign', {
            body: {
              payload,
              secret: secretInput.value,
              alg: algSel.value,
              expiresInSeconds: Number(ttlInput.value) || undefined,
            },
          });
          tokenInput.value = res.token;
          renderDecoded(res.decoded);
          verifyBanner.textContent = '';
          verifyBanner.appendChild(h('div', { class: 'finding pass' }, `Signed valid ${algSel.value} JWT`));
          toast(`Signed ${algSel.value} JWT`, 'ok');
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      async function doVerify() {
        try {
          const res = await api('/api/jwt/verify', {
            body: { token: tokenInput.value, secret: secretInput.value },
          });
          renderDecoded(res.decoded);
          verifyBanner.textContent = '';
          if (res.valid) {
            verifyBanner.appendChild(h('div', { class: 'finding pass' }, 'Signature & claims verified cryptographically (VALID)'));
          } else {
            verifyBanner.appendChild(h('div', { class: 'finding critical' }, `Verification FAILED: ${res.reason || 'Invalid token'}`));
          }
        } catch (err) {
          verifyBanner.textContent = '';
          verifyBanner.appendChild(h('div', { class: 'finding critical' }, err.message));
        }
      }

      async function genKeyPair(type) {
        try {
          const curveMap = { ES384: 'secp384r1', ES512: 'secp521r1' };
          const curve = type === 'ec' ? (curveMap[algSel.value] || 'prime256v1') : undefined;
          const kp = await api('/api/jwt/keypair', { body: curve ? { type, curve } : { type } });
          if (type === 'ec') algSel.value = kp.algorithmHint;
          else if (!algSel.value.startsWith('RS')) algSel.value = kp.algorithmHint;
          secretInput.value = kp.privateKeyPem;
          toast(`Generated ${kp.algorithmHint} keypair! Public key copied to clipboard.`, 'ok');
          await copyText(kp.publicKeyPem, `Generated ${kp.algorithmHint} keypair (Public PEM copied)`);
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      const layout = h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'row-between' },
            h('h2', { class: 'card-title' }, 'Encoded JWT'),
            h(
              'div',
              { class: 'row' },
              h('button', { type: 'button', class: 'btn btn-sm', onClick: doDecode }, 'Decode & Audit'),
              h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: doVerify }, 'Verify Signature'),
              h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => copyText(tokenInput.value) }, 'Copy Token'),
            ),
          ),
          tokenInput,
          verifyBanner,
        ),
        h(
          'div',
          { class: 'grid-2' },
          h(
            'div',
            { class: 'card' },
            h('h2', { class: 'card-title' }, 'Sign / Generate JWT'),
            h(
              'div',
              { class: 'row' },
              h('div', {}, h('label', { class: 'field-label' }, 'Algorithm'), algSel),
              h('div', {}, h('label', { class: 'field-label' }, 'Expires In (sec)'), ttlInput),
              h('button', { type: 'button', class: 'btn btn-ghost btn-sm', style: { marginTop: '18px' }, onClick: () => genKeyPair('ec') }, 'Gen EC Keys'),
              h('button', { type: 'button', class: 'btn btn-ghost btn-sm', style: { marginTop: '18px' }, onClick: () => genKeyPair('rsa') }, 'Gen RSA Keys'),
            ),
            h('div', {}, h('label', { class: 'field-label' }, 'Secret / Private or Public PEM Key'), secretInput),
            h('div', {}, h('label', { class: 'field-label' }, 'Payload JSON'), payloadInput),
            h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn btn-primary', onClick: doSign }, 'Sign New Token')),
          ),
          h(
            'div',
            { class: 'stack' },
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Security Audit Findings'), auditBox),
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Decoded Header'), headerPre),
            h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Decoded Payload & Timestamps'), payloadPre),
          ),
        ),
      );

      root.appendChild(layout);
      void doSign();
    },
  });

  // ───────────────────────────────────────────────────────────────────────────
  // 4. Crypto, Hashing, Encoders & Identity Studio
  // ───────────────────────────────────────────────────────────────────────────
  registerTool({
    id: 'crypto-studio',
    group: 'Security & Identity',
    name: 'Crypto, Encode & IDs',
    icon: '🔑',
    subtitle: 'AES-256-GCM encryption, SHA/BLAKE2b/HMAC, Password entropy, UUIDv7/ULID & Multi-Codec Encoder',
    keywords: ['crypto', 'aes', 'sha256', 'hmac', 'password', 'uuid', 'uuidv7', 'ulid', 'nanoid', 'base64', 'hex', 'gzip', 'encode'],
    render(root) {
      // --- Panel A: Multi-Codec Encoder/Decoder ---
      const codecSel = h(
        'select',
        { style: { width: '165px' } },
        [
          ['base64', 'Base64'],
          ['base64url', 'Base64URL'],
          ['hex', 'Hexadecimal'],
          ['url', 'URL Percent'],
          ['html', 'HTML Entities'],
          ['unicode', 'Unicode \\uXXXX'],
          ['gzip-base64', 'Gzip + Base64'],
          ['deflate-base64', 'Deflate + Base64'],
          ['binary', 'Binary (8-bit)'],
          ['rot13', 'ROT13'],
        ].map(([v, label]) => h('option', { value: v }, label)),
      );
      const encIn = h('textarea', { rows: 3, value: 'DevAnvil — Zero-dependency offline developer workbench!' });
      const encOut = h('pre', { class: 'code-box' }, '');

      async function runCodec(mode) {
        try {
          const res = await api('/api/encode', { body: { mode, codec: codecSel.value, input: encIn.value } });
          encOut.textContent = res.output;
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      // --- Panel B: Hash & HMAC ---
      const hashAlgo = h(
        'select',
        { style: { width: '140px' } },
        ['sha256', 'sha512', 'sha384', 'blake2b512', 'blake2s256', 'sha1', 'md5'].map((a) => h('option', { value: a }, a.toUpperCase())),
      );
      const hashInput = h('textarea', { rows: 2, value: 'hello devanvil' });
      const hmacSecret = h('input', { type: 'text', placeholder: 'Optional HMAC secret key…' });
      const hashOut = h('pre', { class: 'code-box' }, '');

      async function runHash() {
        try {
          const res = await api('/api/crypto/hash', {
            body: { input: hashInput.value, algorithm: hashAlgo.value, hmacSecret: hmacSecret.value || undefined },
          });
          hashOut.textContent = [
            `Algorithm: ${res.algorithm.toUpperCase()} (${res.bits}-bit)`,
            `HEX:       ${res.hex}`,
            `Base64:    ${res.base64}`,
            ...(res.warning ? [`\nWARNING:   ${res.warning}`] : []),
          ].join('\n');
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      // --- Panel C: AES-256-GCM Authenticated Encryption ---
      const aesPass = h('input', { type: 'password', value: 'correct-horse-battery-staple', placeholder: 'Passphrase (scrypt KDF)' });
      const aesIn = h('textarea', { rows: 3, value: 'Top-secret API config payload' });
      const aesOut = h('pre', { class: 'code-box' }, '');

      async function runAes(mode) {
        try {
          const res = await api('/api/crypto/aes', { body: { mode, input: aesIn.value, passphrase: aesPass.value } });
          aesOut.textContent = res.output;
          toast(mode === 'encrypt' ? 'Encrypted with AES-256-GCM' : 'Decrypted & authenticated!', 'ok');
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      // --- Panel D: CSPRNG Password & IDs ---
      const pwLen = h('input', { type: 'number', value: '24', min: '8', max: '128', style: { width: '80px' } });
      const pwSym = h('input', { type: 'checkbox', checked: true });
      const pwAmb = h('input', { type: 'checkbox', checked: true });
      const pwOut = h('div', { class: 'stack' });

      async function genPasswords() {
        try {
          const res = await api('/api/crypto/password', {
            body: { length: Number(pwLen.value), symbols: pwSym.checked, excludeAmbiguous: pwAmb.checked, count: 3 },
          });
          pwOut.textContent = '';
          for (const item of res.items) {
            pwOut.appendChild(
              h(
                'div',
                { class: 'list-item' },
                h(
                  'div',
                  { class: 'row-between' },
                  h('code', { class: 'mono', style: { wordBreak: 'break-all', fontWeight: '600' } }, item.password),
                  h('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => copyText(item.password, 'Password copied') }, 'Copy'),
                ),
                h(
                  'div',
                  { class: 'row' },
                  h('span', { class: `badge ${item.strength === 'very-strong' || item.strength === 'strong' ? 'badge-ok' : 'badge-warn'}` }, `${item.entropyBits} bits (${item.strength})`),
                  h('span', { class: 'badge badge-subtle' }, `Offline crack: ${item.crackTimeEstimate}`),
                ),
              ),
            );
          }
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      const idKind = h(
        'select',
        { style: { width: '140px' } },
        [
          ['uuidv7', 'UUID v7 (Sortable)'],
          ['uuidv4', 'UUID v4 (Random)'],
          ['ulid', 'ULID (26-char)'],
          ['nanoid', 'NanoID (21-char)'],
          ['apikey', 'API Key Token'],
        ].map(([v, l]) => h('option', { value: v }, l)),
      );
      const idOut = h('pre', { class: 'code-box' }, '');

      async function genIds() {
        try {
          const res = await api('/api/crypto/ids', { body: { kind: idKind.value, count: 6 } });
          idOut.textContent = res.ids.join('\n');
        } catch (err) {
          toast(err.message, 'err');
        }
      }

      const layout = h(
        'div',
        { class: 'grid-2' },
        h(
          'div',
          { class: 'card' },
          h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'Multi-Codec Encoder / Decoder'), codecSel),
          encIn,
          h(
            'div',
            { class: 'row' },
            h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => runCodec('encode') }, 'Encode'),
            h('button', { type: 'button', class: 'btn btn-sm', onClick: () => runCodec('decode') }, 'Decode'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => { encIn.value = encOut.textContent; } }, 'Swap -> Input'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => copyText(encOut.textContent) }, 'Copy'),
          ),
          encOut,
        ),
        h(
          'div',
          { class: 'card' },
          h('div', { class: 'row-between' }, h('h2', { class: 'card-title' }, 'Hash & HMAC Generator'), hashAlgo),
          hashInput,
          hmacSecret,
          h(
            'div',
            { class: 'row' },
            h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: runHash }, 'Compute Digest'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => copyText(hashOut.textContent) }, 'Copy'),
          ),
          hashOut,
        ),
        h(
          'div',
          { class: 'card' },
          h('h2', { class: 'card-title' }, 'AES-256-GCM Authenticated Encryption'),
          h('div', {}, h('label', { class: 'field-label' }, 'Passphrase (scrypt + random salt & 96-bit IV)'), aesPass),
          aesIn,
          h(
            'div',
            { class: 'row' },
            h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: () => runAes('encrypt') }, 'Encrypt'),
            h('button', { type: 'button', class: 'btn btn-sm', onClick: () => runAes('decrypt') }, 'Decrypt'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => { aesIn.value = aesOut.textContent; } }, 'Use Output as Input'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => copyText(aesOut.textContent) }, 'Copy'),
          ),
          aesOut,
        ),
        h(
          'div',
          { class: 'stack' },
          h(
            'div',
            { class: 'card' },
            h('h2', { class: 'card-title' }, 'CSPRNG Password & Entropy Studio'),
            h(
              'div',
              { class: 'row' },
              h('span', { style: { fontSize: '12px', color: 'var(--text-muted)' } }, 'Length:'),
              pwLen,
              h('label', { class: 'row', style: { fontSize: '12px' } }, pwSym, 'Symbols'),
              h('label', { class: 'row', style: { fontSize: '12px' } }, pwAmb, 'No Ambiguous'),
              h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: genPasswords }, 'Generate'),
            ),
            pwOut,
          ),
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'row-between' },
              h('h2', { class: 'card-title' }, 'ID & Token Batch Generator'),
              h('div', { class: 'row' }, idKind, h('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: genIds }, 'Generate'), h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => copyText(idOut.textContent) }, 'Copy All')),
            ),
            idOut,
          ),
        ),
      );

      root.appendChild(layout);
      void runCodec('encode');
      void runHash();
      void genPasswords();
      void genIds();
    },
  });
})();
