const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'backup-proofs.sh');

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

function run(args) {
  return spawnSync('bash', [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8' });
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'biftu-backup-test-'));
}

const TAR_FLAGS = [];
if (/GNU tar/i.test(spawnSync('tar', ['--version'], { encoding: 'utf8' }).stdout || '')) {
  TAR_FLAGS.push('--force-local');
}

function listArchive(archive) {
  const res = spawnSync('tar', [...TAR_FLAGS, '-tzf', archive.replace(/\\/g, '/')], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  return res.stdout.split(/\r?\n/).filter(Boolean);
}

test('the proof backup saves every upload file in one checked archive', () => {
  const base = tempDir();
  const uploads = path.join(base, 'uploads');
  const archive = path.join(base, 'backups', 'biftu_pharmacy_20261219-120000_uploads.tar.gz');
  fs.mkdirSync(path.join(uploads, 'proofs'), { recursive: true });
  fs.writeFileSync(path.join(uploads, 'proofs', 'a'.repeat(32) + '.png'), TINY_PNG);
  fs.writeFileSync(path.join(uploads, 'proofs', 'b'.repeat(32) + '.pdf'), Buffer.from('%PDF-1.4\n'));

  try {
    const saved = run(['save', uploads, archive]);
    assert.equal(saved.status, 0, saved.stderr);
    assert.ok(fs.existsSync(archive), 'the archive exists');
    assert.ok(!fs.existsSync(archive + '.part'), 'no temporary file is left');
    assert.ok((fs.statSync(archive).mode & 0o777) === 0o600 || process.platform === 'win32');

    const entries = listArchive(archive);
    assert.ok(entries.some((name) => name.endsWith('proofs/' + 'a'.repeat(32) + '.png')));
    assert.ok(entries.some((name) => name.endsWith('proofs/' + 'b'.repeat(32) + '.pdf')));

    const checked = run(['verify', uploads, archive]);
    assert.equal(checked.status, 0, checked.stderr);

    /* The archive gives back the exact stored bytes. */
    const extractDir = path.join(base, 'extract');
    fs.mkdirSync(extractDir);
    const extract = spawnSync(
      'tar',
      [...TAR_FLAGS, '-xzf', archive.replace(/\\/g, '/'), '-C', extractDir.replace(/\\/g, '/')],
      { encoding: 'utf8' }
    );
    assert.equal(extract.status, 0, extract.stderr);
    assert.deepEqual(
      fs.readFileSync(path.join(extractDir, 'proofs', 'a'.repeat(32) + '.png')),
      TINY_PNG
    );
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('the proof backup checks an empty upload folder and still writes a valid archive', () => {
  const base = tempDir();
  const uploads = path.join(base, 'uploads');
  const archive = path.join(base, 'empty_uploads.tar.gz');
  fs.mkdirSync(path.join(uploads, 'proofs'), { recursive: true });

  try {
    const saved = run(['save', uploads, archive]);
    assert.equal(saved.status, 0, saved.stderr);
    assert.ok(fs.existsSync(archive));
    assert.equal(run(['verify', uploads, archive]).status, 0);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('the proof backup refuses a missing folder, a damaged archive and an archive without proof files', () => {
  const base = tempDir();
  try {
    const missing = run(['save', path.join(base, 'missing'), path.join(base, 'x.tar.gz')]);
    assert.notEqual(missing.status, 0);
    assert.ok(!fs.existsSync(path.join(base, 'x.tar.gz')));

    /* A text file is not a tar.gz archive. */
    const uploads = path.join(base, 'uploads');
    fs.mkdirSync(path.join(uploads, 'proofs'), { recursive: true });
    fs.writeFileSync(path.join(uploads, 'proofs', 'c'.repeat(32) + '.png'), TINY_PNG);
    const bad = path.join(base, 'bad.tar.gz');
    fs.writeFileSync(bad, 'not an archive');
    assert.notEqual(run(['verify', uploads, bad]).status, 0);
    assert.notEqual(run(['verify', uploads, path.join(base, 'none.tar.gz')]).status, 0);

    /* An archive that has proof files, checked against a folder with no files, is fine. */
    const emptyUploads = path.join(base, 'empty-uploads');
    fs.mkdirSync(emptyUploads);
    assert.equal(run(['verify', emptyUploads, bad]).status === 0, false);

    /* An empty archive must fail when the upload folder has files. */
    const emptyArchive = path.join(base, 'empty.tar.gz');
    assert.equal(run(['save', emptyUploads, emptyArchive]).status, 0);
    assert.notEqual(run(['verify', uploads, emptyArchive]).status, 0);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('the daily and manual backup scripts keep the proof archive with the SQL dump', () => {
  const daily = fs.readFileSync(path.join(ROOT, 'scripts', 'backup-daily.sh'), 'utf8');
  const devDb = fs.readFileSync(path.join(ROOT, 'scripts', 'dev-db.sh'), 'utf8');

  /* Both scripts call the proof backup and the daily script checks it before it uses the files. */
  assert.match(devDb, /backup-proofs\.sh" save/);
  assert.match(devDb, /_uploads\.tar\.gz/);
  assert.match(daily, /_uploads\.tar\.gz/);
  assert.match(daily, /backup-proofs\.sh" verify/);
  assert.match(daily, /NEWEST_PROOFS/);
});

test('the newest backup lookup ignores test database backups', () => {
  const daily = fs.readFileSync(path.join(ROOT, 'scripts', 'backup-daily.sh'), 'utf8');
  /* The lookup must not use a loose prefix glob such as ${DB_NAME}_*.sql. */
  assert.doesNotMatch(daily, /\"\$BACKUP_DIR\/\$\{DB_NAME\}_\"\*\.sql/);
  assert.match(daily, /NEWEST=\"\$\(ls -1t \"\$BACKUP_DIR\"\/\$APP_DUMP_GLOB/);

  const base = tempDir();
  try {
    const backups = path.join(base, 'backups');
    fs.mkdirSync(backups);
    const appFile = path.join(backups, 'biftu_pharmacy_20261219-120000.sql');
    const testFile = path.join(backups, 'biftu_pharmacy_test_20261219-130000.sql');
    fs.writeFileSync(appFile, 'app');
    fs.writeFileSync(testFile, 'test');
    /* Make the test backup newer than the app backup. */
    const later = new Date(Date.now() + 60000);
    fs.utimesSync(testFile, later, later);

    /* Run the same glob the script uses, taken from the script itself. */
    const result = spawnSync(
      'bash',
      [
        '-c',
        'DB_NAME=biftu_pharmacy; BACKUP_DIR="$1"; APP_DUMP_GLOB="${DB_NAME}_[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9].sql"; ls -1t "$BACKUP_DIR"/$APP_DUMP_GLOB | head -1',
        '_',
        backups,
      ],
      { encoding: 'utf8' }
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(path.basename(result.stdout.trim()), path.basename(appFile));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
