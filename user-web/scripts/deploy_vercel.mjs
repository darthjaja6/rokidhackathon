import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const token = process.env.VERCEL_TOKEN;
if (!token) {
  console.error(
    'Missing VERCEL_TOKEN. Add VERCEL_TOKEN in GitHub Repository Secrets (Settings -> Secrets and variables -> Actions).'
  );
  process.exit(1);
}

const projectName = process.env.VERCEL_PROJECT_NAME;
if (!projectName) {
  console.error('Missing VERCEL_PROJECT_NAME (expected e.g. rokid-bounty-board or rokid-bounty-board-staging).');
  process.exit(1);
}

const teamId = process.env.VERCEL_TEAM_ID;
if (!teamId) {
  console.error('Missing VERCEL_TEAM_ID.');
  process.exit(1);
}

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const teamQuery = `teamId=${encodeURIComponent(teamId)}`;
const jsonHeaders = {
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
};

async function uploadBlob(buf, sha) {
  const res = await fetch(`https://api.vercel.com/v2/files?${teamQuery}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(buf.length),
      'x-vercel-digest': sha,
    },
    body: buf,
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`File upload failed (${res.status}) for ${sha}: ${errText}`);
  }
}

async function main() {
  const userRes = await fetch('https://api.vercel.com/v2/user', { headers: jsonHeaders });
  if (!userRes.ok) {
    const errText = await userRes.text();
    throw new Error(`Vercel auth check failed (${userRes.status}): ${errText}`);
  }
  const userData = await userRes.json();
  const actor = userData.user?.username ?? userData.user?.email;
  if (!actor) {
    throw new Error('Vercel /v2/user response did not include username or email');
  }
  console.log(`Authenticated Vercel user: ${actor}`);
  console.log(`Target Vercel project: ${projectName} (${teamId})`);

  const rawPaths = execSync('git ls-files --cached --others --exclude-standard', {
    cwd: appDir,
    encoding: 'utf8',
  })
    .split('\n')
    .map((line) => line.trim());

  const uniquePaths = Array.from(new Set(rawPaths)).filter(
    (p) =>
      Boolean(p) &&
      existsSync(join(appDir, p)) &&
      !p.startsWith('scripts/') &&
      !p.startsWith('server/') &&
      (!p.startsWith('design/') || p === 'design/spec/tokens.css')
  );

  if (uniquePaths.length === 0) {
    throw new Error(`No deployable files found under ${appDir}`);
  }

  console.log(`Preparing ${uniquePaths.length} runtime/build files from user-web/...`);

  const entries = uniquePaths.map((relPath) => {
    const buf = readFileSync(join(appDir, relPath));
    const sha = createHash('sha1').update(buf).digest('hex');
    return { relPath, buf, sha, size: buf.length };
  });

  const uniqueBySha = new Map();
  for (const e of entries) {
    if (!uniqueBySha.has(e.sha)) uniqueBySha.set(e.sha, e.buf);
  }
  const blobs = Array.from(uniqueBySha.entries());
  console.log(`Uploading ${blobs.length} unique blobs via /v2/files...`);

  const concurrency = 6;
  for (let i = 0; i < blobs.length; i += concurrency) {
    await Promise.all(blobs.slice(i, i + concurrency).map(([sha, buf]) => uploadBlob(buf, sha)));
  }

  const files = entries.map(({ relPath, sha, size }) => ({ file: relPath, sha, size }));

  const createRes = await fetch(
    `https://api.vercel.com/v13/deployments?${teamQuery}&skipAutoDetectionConfirmation=1`,
    {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        name: projectName,
        target: 'production',
        projectSettings: {
          framework: 'vite',
          installCommand: 'npm ci',
          buildCommand: 'npm run build',
          outputDirectory: 'dist',
        },
        files,
      }),
    }
  );

  const deployData = await createRes.json();
  if (!createRes.ok) {
    throw new Error(
      `Deployment creation failed (${createRes.status}): ${JSON.stringify(deployData, null, 2)}`
    );
  }

  console.log(`Created deployment ${deployData.id} (initial state: ${deployData.readyState})`);

  for (let i = 0; i < 60; i += 1) {
    await new Promise((r) => setTimeout(r, 3000));
    const statusRes = await fetch(
      `https://api.vercel.com/v13/deployments/${deployData.id}?${teamQuery}`,
      { headers: jsonHeaders }
    );
    if (!statusRes.ok) {
      const errText = await statusRes.text();
      throw new Error(`Deployment status poll failed (${statusRes.status}): ${errText}`);
    }
    const statusData = await statusRes.json();
    console.log(`[${(i + 1) * 3}s] readyState=${statusData.readyState}`);

    if (statusData.readyState === 'READY') {
      const deploymentUrl = `https://${statusData.url}`;
      const aliases = (statusData.alias || []).map((a) => `https://${a}`);
      const primaryUrl = aliases[0] ?? deploymentUrl;
      console.log('DEPLOYMENT READY!');
      console.log(`Primary URL: ${primaryUrl}`);
      console.log(`Deployment URL: ${deploymentUrl}`);

      if (process.env.GITHUB_STEP_SUMMARY) {
        const summaryMd = [
          `### Vercel Deployment Ready (\`${projectName}\`)`,
          `- **Primary URL**: ${primaryUrl}`,
          `- **Admin Console**: ${primaryUrl}/admin`,
          `- **Immutable Deployment**: ${deploymentUrl}`,
          '',
        ].join('\n');
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, summaryMd, 'utf8');
      }
      return;
    }

    if (statusData.readyState === 'ERROR' || statusData.readyState === 'CANCELED') {
      const eventsRes = await fetch(
        `https://api.vercel.com/v3/deployments/${deployData.id}/events?${teamQuery}`,
        { headers: jsonHeaders }
      );
      const buildLogs = await eventsRes.text();
      throw new Error(
        `Deployment ended in ${statusData.readyState}: ${JSON.stringify(statusData, null, 2)}\nBuild logs:\n${buildLogs}`
      );
    }
  }

  throw new Error('Timed out waiting for Vercel deployment to reach READY state.');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
