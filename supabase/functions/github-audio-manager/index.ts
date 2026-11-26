import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-file-name, x-file-size, x-old-asset-id',
  'Access-Control-Allow-Methods': 'POST, DELETE, OPTIONS',
};

const ALLOWED_EXTENSIONS = new Set([
  '.mp3',
  '.m4a',
  '.ogg',
  '.aac',
  '.wav',
  '.opus',
  '.flac',
  '.webm',
]);

const PROTECTED_SEED_FILENAMES = new Set([
  '01-midnight-service-1.mp3',
  '02-midnight-service-2.mp3',
  '03-midnight-service-3.mp3',
  '04-midnight-tasbeha.mp3',
  '05-baker-prayer.mp3',
  '06-divine-liturgy.mp3',
  '07-third-hour.mp3',
  '08-sixth-hour.mp3',
  '09-ninth-hour.mp3',
  '10-sunset-prayer.mp3',
  '11-compline-prayer.mp3',
]);

const jsonResponse = (body: Record<string, unknown>, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });

const extractSafeExtension = (fileNameHeader: string | null): string => {
  if (!fileNameHeader) return '.mp3';
  const cleaned = fileNameHeader.trim().toLowerCase();
  const dotIdx = cleaned.lastIndexOf('.');
  if (dotIdx === -1) return '.mp3';
  const ext = cleaned.slice(dotIdx);
  return ALLOWED_EXTENSIONS.has(ext) ? ext : '.mp3';
};

const parseAssetId = (raw: unknown): string | null => {
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0) {
    return String(raw);
  }
  if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
    return raw.trim();
  }
  return null;
};

const extractFilenameFromReleaseUrl = (rawUrl: unknown): string | null => {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname.toLowerCase() !== 'github.com') return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    // /{owner}/{repo}/releases/download/{tag}/{filename}
    if (
      parts.length >= 6 &&
      parts[2] === 'releases' &&
      parts[3] === 'download'
    ) {
      const filename = decodeURIComponent(parts[parts.length - 1]);
      if (PROTECTED_SEED_FILENAMES.has(filename)) {
        return null;
      }
      return filename;
    }
    return null;
  } catch {
    return null;
  }
};

const githubBaseHeaders = (token: string): Record<string, string> => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'marbotrs-church-radio-edge',
});

const getOrCreateReleaseId = async (
  owner: string,
  repo: string,
  tag: string,
  token: string
): Promise<number> => {
  const tagUrl = `https://api.github.com/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(tag)}`;
  const existingRes = await fetch(tagUrl, {
    method: 'GET',
    headers: githubBaseHeaders(token),
  });

  if (existingRes.ok) {
    const existing = (await existingRes.json()) as { id: number };
    return existing.id;
  }

  if (existingRes.status !== 404) {
    const detail = await existingRes.text();
    throw new Error(
      `Failed to read GitHub Release (${existingRes.status}): ${detail}`
    );
  }

  const createRes = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/releases`,
    {
      method: 'POST',
      headers: {
        ...githubBaseHeaders(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tag_name: tag,
        name: 'Church Radio Audio Library',
        body: 'Managed audio library for Mar Botros Church Radio.',
        draft: false,
        prerelease: false,
      }),
    }
  );

  if (!createRes.ok) {
    const detail = await createRes.text();
    throw new Error(
      `Failed to create GitHub Release (${createRes.status}): ${detail}`
    );
  }

  const created = (await createRes.json()) as { id: number };
  return created.id;
};

const findAssetIdByFilename = async (
  owner: string,
  repo: string,
  tag: string,
  filename: string,
  token: string
): Promise<string | null> => {
  const tagUrl = `https://api.github.com/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(tag)}`;
  const res = await fetch(tagUrl, {
    method: 'GET',
    headers: githubBaseHeaders(token),
  });
  if (!res.ok) return null;
  const release = (await res.json()) as {
    assets?: Array<{ id: number; name: string }>;
  };
  const found = release.assets?.find((a) => a.name === filename);
  return found ? String(found.id) : null;
};

const deleteGithubAsset = async (
  owner: string,
  repo: string,
  assetId: string,
  token: string
): Promise<{ status: number; alreadyDeleted: boolean }> => {
  const res = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/releases/assets/${assetId}`,
    {
      method: 'DELETE',
      headers: githubBaseHeaders(token),
    }
  );

  if (res.status === 404) {
    return { status: 404, alreadyDeleted: true };
  }

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(
      `Failed to delete GitHub asset ${assetId} (${res.status}): ${detail}`
    );
  }

  return { status: res.status, alreadyDeleted: false };
};

const verifyAdminCaller = async (
  req: Request
): Promise<{ ok: true; userId: string } | { ok: false; response: Response }> => {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
    return {
      ok: false,
      response: jsonResponse({ error: 'Missing Authorization Bearer token' }, 401),
    };
  }

  const jwt = authHeader.slice(7).trim();
  if (!jwt) {
    return {
      ok: false,
      response: jsonResponse({ error: 'Empty Bearer token' }, 401),
    };
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')?.trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'Supabase runtime environment is not configured' },
        500
      ),
    };
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: { Authorization: `Bearer ${jwt}` },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data: userData, error: userErr } = await userClient.auth.getUser(jwt);
  if (userErr || !userData?.user) {
    return {
      ok: false,
      response: jsonResponse({ error: 'Invalid or expired auth token' }, 401),
    };
  }

  const { data: adminRow, error: adminErr } = await userClient
    .from('admin_users')
    .select('user_id')
    .eq('user_id', userData.user.id)
    .maybeSingle();

  if (adminErr || !adminRow) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'Forbidden: caller is not an authorized church radio admin' },
        403
      ),
    };
  }

  return { ok: true, userId: userData.user.id };
};

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: CORS_HEADERS });
  }

  if (req.method !== 'POST' && req.method !== 'DELETE') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const authCheck = await verifyAdminCaller(req);
  if (!authCheck.ok) {
    return authCheck.response;
  }

  const githubToken = Deno.env.get('GITHUB_TOKEN')?.trim();
  const githubOwner = Deno.env.get('GITHUB_OWNER')?.trim() || 'mrbotrs30-alt';
  const githubRepo =
    Deno.env.get('GITHUB_REPO')?.trim() || 'marbotrs-radio-audio';
  const githubTag = Deno.env.get('GITHUB_RELEASE_TAG')?.trim() || 'audio-v1';

  if (!githubToken || !githubOwner || !githubRepo) {
    return jsonResponse(
      {
        error:
          'GitHub storage secrets (GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO) are not configured',
      },
      500
    );
  }

  try {
    if (req.method === 'DELETE') {
      const payload = (await req.json().catch(() => null)) as {
        github_asset_id?: unknown;
        audio_url?: unknown;
      } | null;
      let assetId = parseAssetId(payload?.github_asset_id);
      if (!assetId && payload?.audio_url) {
        const filename = extractFilenameFromReleaseUrl(payload.audio_url);
        if (filename) {
          assetId = await findAssetIdByFilename(
            githubOwner,
            githubRepo,
            githubTag,
            filename,
            githubToken
          );
        }
      }
      if (!assetId) {
        return jsonResponse({
          deleted: false,
          already_deleted: true,
        });
      }

      const result = await deleteGithubAsset(
        githubOwner,
        githubRepo,
        assetId,
        githubToken
      );

      return jsonResponse({
        deleted: true,
        github_asset_id: Number(assetId),
        already_deleted: result.alreadyDeleted,
      });
    }

    // POST: Zero-memory streaming upload directly from req.body to GitHub Releases
    if (!req.body) {
      return jsonResponse({ error: 'Missing binary audio body' }, 400);
    }

    const contentLengthHeader =
      req.headers.get('x-file-size')?.trim() ||
      req.headers.get('content-length')?.trim();
    const contentLength = contentLengthHeader
      ? Number.parseInt(contentLengthHeader, 10)
      : NaN;

    if (!Number.isFinite(contentLength) || contentLength <= 0) {
      return jsonResponse(
        { error: 'Valid Content-Length header is required for streaming upload' },
        400
      );
    }

    const contentType =
      req.headers.get('content-type')?.trim() || 'audio/mpeg';
    const ext = extractSafeExtension(req.headers.get('x-file-name'));
    const safeName = `radio-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
    const oldAssetId = parseAssetId(req.headers.get('x-old-asset-id'));

    const releaseId = await getOrCreateReleaseId(
      githubOwner,
      githubRepo,
      githubTag,
      githubToken
    );

    const uploadUrl = `https://uploads.github.com/repos/${githubOwner}/${githubRepo}/releases/${releaseId}/assets?name=${encodeURIComponent(safeName)}`;

    const uploadRes = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        ...githubBaseHeaders(githubToken),
        'Content-Type': contentType,
        'Content-Length': String(contentLength),
      },
      body: req.body,
    });

    if (!uploadRes.ok) {
      const errDetail = await uploadRes.text();
      return jsonResponse(
        {
          error: `GitHub asset upload failed (${uploadRes.status})`,
          details: errDetail.slice(0, 400),
        },
        502
      );
    }

    const asset = (await uploadRes.json()) as {
      id: number;
      name: string;
      size: number;
      browser_download_url: string;
    };

    // Best-effort cleanup of replaced GitHub asset after new upload succeeds
    if (oldAssetId) {
      try {
        await deleteGithubAsset(
          githubOwner,
          githubRepo,
          oldAssetId,
          githubToken
        );
      } catch {
        // Non-fatal: new asset is already uploaded safely
      }
    }

    return jsonResponse({
      audio_url: asset.browser_download_url,
      github_asset_id: asset.id,
      filename: asset.name,
      size: asset.size,
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unexpected server error' },
      500
    );
  }
});
