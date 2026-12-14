// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FEED_MAX_BYTES, fetchSignedFeed, SIG_MAX_BYTES } from '../../electron/mac-update';
import { publicKeyOf, UPDATE_PUBLIC_KEY, verifyFeed } from '../../electron/update-key';

/* #198 phần 2: latest-mac.yml ký Ed25519. App chỉ đọc sha512, size, version sau khi chữ ký đúng (electron/update-key.ts,
   electron/mac-update.ts fetchSignedFeed); release.yml ký bằng scripts/sign-update-feed.mjs. Khoá thử sinh lúc chạy, không
   commit khoá bí mật nào. */

const ROOT = path.resolve(import.meta.dirname, '../..');
const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { pub: publicKey, priv: privateKey, pubPem: publicKey.export({ type: 'spki', format: 'pem' }) as string, privPem: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string };
};
const k = pair();
const other = pair();
const YML = Buffer.from(`version: 0.2.0\nfiles:\n  - url: Tawny-0.2.0-mac-arm64.zip\n    sha512: abc==\n    size: 10\npath: Tawny-0.2.0-mac-arm64.zip\nsha512: abc==\nreleaseDate: '2026-12-09T00:00:00.000Z'\n`);
const sigOf = (data: Uint8Array, key: KeyObject = k.priv) => sign(null, data, key).toString('base64');
const flip = (b: Uint8Array, i: number) => { const c = Buffer.from(b); c[i] ^= 1; return c; };

describe('verifyFeed: chữ ký Ed25519 trên đúng byte của latest-mac.yml', () => {
  it('khoá nhúng trong app là khoá công khai Ed25519 trong brief', () => {
    expect(publicKeyOf(UPDATE_PUBLIC_KEY)?.asymmetricKeyType).toBe('ed25519');
    expect(UPDATE_PUBLIC_KEY).toContain('MCowBQYDK2VwAyEATtvQzgz7HNtKiMIg2javyzUIRE5UrXpjCisjKrZLKNM=');
  });
  it('chữ ký đúng: true; kèm xuống dòng ở cuối vẫn đúng', () => {
    expect(verifyFeed(YML, sigOf(YML), publicKeyOf(k.pubPem))).toBe(true);
    expect(verifyFeed(YML, sigOf(YML) + '\n', publicKeyOf(k.pubPem))).toBe(true);
  });
  it('sai 1 byte của file (mọi vị trí thử): false', () => {
    const sig = sigOf(YML);
    for (const i of [0, 9, Math.floor(YML.length / 2), YML.length - 1]) expect(verifyFeed(flip(YML, i), sig, publicKeyOf(k.pubPem)), String(i)).toBe(false);
    // Thêm hay bớt một byte
    expect(verifyFeed(Buffer.concat([YML, Buffer.from(' ')]), sig, publicKeyOf(k.pubPem))).toBe(false);
    expect(verifyFeed(YML.subarray(0, -1), sig, publicKeyOf(k.pubPem))).toBe(false);
  });
  it('sai 1 byte của chữ ký: false', () => {
    const raw = sign(null, YML, k.priv);
    for (const i of [0, 31, 63]) expect(verifyFeed(YML, flip(raw, i).toString('base64'), publicKeyOf(k.pubPem)), String(i)).toBe(false);
  });
  it('khoá khác (bản ký bằng khoá không phải của app): false', () => {
    expect(verifyFeed(YML, sigOf(YML, other.priv), publicKeyOf(k.pubPem))).toBe(false);
    expect(verifyFeed(YML, sigOf(YML), publicKeyOf(UPDATE_PUBLIC_KEY))).toBe(false);
  });
  it('chữ ký rỗng, không phải base64, sai độ dài: false, không ném', () => {
    const key = publicKeyOf(k.pubPem);
    for (const s of ['', '   ', 'not base64!', sigOf(YML).slice(0, 40), Buffer.alloc(65).toString('base64'), sigOf(YML) + 'AAAA', 'é'.repeat(88)]) expect(verifyFeed(YML, s, key), s).toBe(false);
  });
  it('khoá null (PEM dev hỏng), PEM hỏng hay khoá không phải Ed25519: publicKeyOf null, verifyFeed false', () => {
    expect(publicKeyOf('-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----\n')).toBeNull();
    expect(publicKeyOf('')).toBeNull();
    const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey.export({ type: 'spki', format: 'pem' }) as string;
    expect(publicKeyOf(rsa)).toBeNull();
    expect(verifyFeed(YML, sigOf(YML), null)).toBe(false);
  });
});

type Spec = number | { status?: number; body?: Uint8Array | string; url?: string; hang?: 'headers' | 'body'; reject?: true };
const BASE = 'https://github.com/o/r/releases/download/v0.2.0/';
/** fetch giả: latest-mac.yml và .sig theo spec; ghi lại URL đã gọi */
function feed(yml: Spec, sig: Spec) {
  const calls: string[] = [];
  const fetch = async (url: string): Promise<Response> => {
    calls.push(url);
    const spec = url.endsWith('latest-mac.yml') ? yml : url.endsWith('latest-mac.yml.sig') ? sig : 404;
    const s = typeof spec === 'number' ? { status: spec } : spec;
    if (s.reject) throw new Error('ECONNRESET');
    if (s.hang === 'headers') return new Promise<Response>(() => {});
    const status = s.status ?? 200;
    const body = s.hang === 'body'
      ? new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array([1])); } })
      : status === 200 ? (typeof s.body === 'string' ? Buffer.from(s.body) : s.body ?? new Uint8Array()) : null;
    return Object.defineProperty(new Response(body as BodyInit | null, { status }), 'url', { value: s.url ?? url });
  };
  return { fetch, calls };
}
const go = (yml: Spec, sig: Spec, key: KeyObject | null = publicKeyOf(k.pubPem)) => {
  const f = feed(yml, sig);
  return { f, p: fetchSignedFeed({ base: BASE, fetch: f.fetch, key, stallMs: 50 }) };
};

describe('fetchSignedFeed: tải latest-mac.yml và .sig, kiểm chữ ký rồi mới đọc YAML', () => {
  it('chữ ký đúng: trả version và files từ đúng file đã ký; tải từ thư mục release của tag', async () => {
    const { f, p } = go({ body: YML }, { body: sigOf(YML) });
    await expect(p).resolves.toEqual({ version: '0.2.0', files: [{ url: 'Tawny-0.2.0-mac-arm64.zip', sha512: 'abc==', size: 10 }] });
    expect(f.calls).toEqual([BASE + 'latest-mac.yml', BASE + 'latest-mac.yml.sig']);
  });
  // Bảng .sig × kết quả (yml 200 đúng): chỉ 404, rỗng, quá cỡ, sai chữ ký là signature; lỗi mạng và mã HTTP khác là network (Retry)
  it.each<[string, Spec, string]>([
    ['404 (release không ký)', 404, 'signature'],
    ['200 rỗng', { body: '' }, 'signature'],
    [`quá ${SIG_MAX_BYTES} byte`, { body: 'A'.repeat(SIG_MAX_BYTES + 1) }, 'signature'],
    ['200 rác', { body: 'hello' }, 'signature'],
    ['500', 500, 'network'],
    ['503', 503, 'network'],
    ['403 (giới hạn GitHub)', 403, 'network'],
    ['đứt mạng', { reject: true }, 'network'],
    ['không trả lời (đứng ở header)', { hang: 'headers' }, 'network'],
    ['đứng giữa body', { hang: 'body' }, 'network'],
    ['chuyển hướng sang http', { body: sigOf(YML), url: 'http://evil.example/latest-mac.yml.sig' }, 'verify'],
  ])('.sig %s → %s', async (_, sig, kind) => {
    await expect(go({ body: YML }, sig).p).rejects.toMatchObject({ kind });
  });
  // Bảng latest-mac.yml × kết quả (.sig đúng)
  it.each<[string, Spec, string]>([
    ['404', 404, 'network'],
    ['500', 500, 'network'],
    ['đứt mạng', { reject: true }, 'network'],
    ['không trả lời', { hang: 'headers' }, 'network'],
    ['đứng giữa body', { hang: 'body' }, 'network'],
    [`quá ${FEED_MAX_BYTES} byte`, { body: Buffer.alloc(FEED_MAX_BYTES + 1, 0x20) }, 'verify'],
    ['chuyển hướng sang http', { body: YML, url: 'http://evil.example/latest-mac.yml' }, 'verify'],
    ['sai 1 byte (sha512 bị đổi)', { body: flip(YML, YML.indexOf('abc')) }, 'signature'],
  ])('latest-mac.yml %s → %s', async (_, yml, kind) => {
    await expect(go(yml, { body: sigOf(YML) }).p).rejects.toMatchObject({ kind });
  });
  it('lỗi yml: không tải .sig', async () => {
    const { f, p } = go(500, { body: sigOf(YML) });
    await expect(p).rejects.toMatchObject({ kind: 'network' });
    expect(f.calls).toEqual([BASE + 'latest-mac.yml']);
  });
  it('ký bằng khoá khác: signature', async () => {
    await expect(go({ body: YML }, { body: sigOf(YML, other.priv) }).p).rejects.toMatchObject({ kind: 'signature', message: 'bad signature' });
  });
  it('khoá null (TAWNY_UPDATE_PUBKEY hỏng): signature, không ném lỗi khác', async () => {
    await expect(go({ body: YML }, { body: sigOf(YML) }, null).p).rejects.toMatchObject({ kind: 'signature' });
  });
  it('kiểm chữ ký trước khi đọc YAML: file không phải YAML mà chữ ký sai vẫn là signature', async () => {
    const junk = Buffer.from('{{{ not: yaml');
    await expect(go({ body: junk }, { body: sigOf(YML) }).p).rejects.toMatchObject({ kind: 'signature' });
  });
  it('chữ ký đúng nhưng YAML hỏng, không phải UTF-8 hay thiếu version: verify', async () => {
    for (const body of [Buffer.from('{{{ not: yaml'), Buffer.from([0xff, 0xfe, 0x00]), Buffer.from('files: []\n'), Buffer.from('- a\n')]) {
      await expect(go({ body }, { body: sigOf(body) }).p, body.toString()).rejects.toMatchObject({ kind: 'verify' });
    }
  });
  it('YAML có tag lạ (!!js/function): JSON_SCHEMA từ chối, verify', async () => {
    const body = Buffer.from('version: !!js/function "function(){}"\n');
    await expect(go({ body }, { body: sigOf(body) }).p).rejects.toMatchObject({ kind: 'verify' });
  });
});

describe('scripts/sign-update-feed.mjs (release.yml, job publish)', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'tawny-sign-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  /** Chép script vào một cây giả có electron/update-key.ts mang khoá công khai pubPem */
  function tree(pubPem: string) {
    mkdirSync(path.join(dir, 'scripts')); mkdirSync(path.join(dir, 'electron'));
    copyFileSync(path.join(ROOT, 'scripts', 'sign-update-feed.mjs'), path.join(dir, 'scripts', 'sign-update-feed.mjs'));
    writeFileSync(path.join(dir, 'electron', 'update-key.ts'), `export const UPDATE_PUBLIC_KEY = \`${pubPem}\`;\n`);
    writeFileSync(path.join(dir, 'latest-mac.yml'), YML);
  }
  const run = (env: Record<string, string>) => spawnSync(process.execPath, [path.join(dir, 'scripts', 'sign-update-feed.mjs'), path.join(dir, 'latest-mac.yml')], {
    env: { PATH: process.env.PATH, ...env }, encoding: 'utf8',
  });
  it('ký đúng: latest-mac.yml.sig kiểm được bằng khoá công khai; log không có khoá', () => {
    tree(k.pubPem);
    const r = run({ TAWNY_UPDATE_SIGNING_KEY: k.privPem });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const sig = readFileSync(path.join(dir, 'latest-mac.yml.sig'), 'utf8');
    expect(verifyFeed(readFileSync(path.join(dir, 'latest-mac.yml')), sig, publicKeyOf(k.pubPem))).toBe(true);
    const body = k.privPem.split('\n')[1];
    expect(r.stdout + r.stderr).not.toContain(body);
  });
  it('thiếu secret ngoài release (chạy tay, branch, tag không phải v*): ::warning::, không có .sig, thoát 0', () => {
    tree(k.pubPem);
    for (const ref of [undefined, 'refs/heads/main', 'refs/heads/v2', 'refs/tags/nightly', 'refs/pull/1/merge']) {
      for (const key of [undefined, '', '  \n']) {
        const env: Record<string, string> = {};
        if (ref !== undefined) env.GITHUB_REF = ref;
        if (key !== undefined) env.TAWNY_UPDATE_SIGNING_KEY = key;
        const r = run(env);
        expect(r.status, `${ref} ${JSON.stringify(key)}`).toBe(0);
        expect(r.stdout).toMatch(/^::warning::TAWNY_UPDATE_SIGNING_KEY is not set/);
        expect(existsSync(path.join(dir, 'latest-mac.yml.sig'))).toBe(false);
      }
    }
  });
  it('thiếu secret khi release tag v* (#242): ::error::, thoát 1, không có .sig', () => {
    tree(k.pubPem);
    for (const key of [undefined, '', '  \n']) {
      const env: Record<string, string> = { GITHUB_REF: 'refs/tags/v0.3.2' };
      if (key !== undefined) env.TAWNY_UPDATE_SIGNING_KEY = key;
      const r = run(env);
      expect(r.status, JSON.stringify(key)).toBe(1);
      expect(r.stdout).toMatch(/^::error::TAWNY_UPDATE_SIGNING_KEY is not set for the release of refs\/tags\/v0\.3\.2/);
      expect(existsSync(path.join(dir, 'latest-mac.yml.sig'))).toBe(false);
    }
  });
  it('release tag v* có secret đúng: vẫn ký và thoát 0', () => {
    tree(k.pubPem);
    const r = run({ GITHUB_REF: 'refs/tags/v0.3.2', TAWNY_UPDATE_SIGNING_KEY: k.privPem });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(existsSync(path.join(dir, 'latest-mac.yml.sig'))).toBe(true);
  });
  it('khoá secret không khớp khoá nhúng trong app: ::error::, thoát 1, không để lại .sig', () => {
    tree(k.pubPem);
    const r = run({ TAWNY_UPDATE_SIGNING_KEY: other.privPem });
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^::error::.*does not match UPDATE_PUBLIC_KEY/);
    expect(existsSync(path.join(dir, 'latest-mac.yml.sig'))).toBe(false);
  });
  it('secret không phải PEM hay không phải Ed25519: ::error::, thoát 1, không in nội dung secret', () => {
    tree(k.pubPem);
    const r = run({ TAWNY_UPDATE_SIGNING_KEY: 's3cr3t-value' });
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).not.toContain('s3cr3t-value');
    const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
    expect(run({ TAWNY_UPDATE_SIGNING_KEY: rsa }).stdout).toMatch(/^::error::.*not an Ed25519 key/);
  });
  it('script đọc được khoá nhúng thật trong electron/update-key.ts', async () => {
    const { embeddedPublicKey } = await import('../../scripts/sign-update-feed.mjs');
    expect(embeddedPublicKey()).toBe(UPDATE_PUBLIC_KEY);
  });
});
