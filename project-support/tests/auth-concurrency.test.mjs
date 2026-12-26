import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is required for MySQL auth tests');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { getPool } = await import('../../lib/database.ts');
const { createAuthService } = await import('../../lib/auth-service.ts');
const { authUnitOfWork, userRepository, sessionRepository, loginAttemptRepository, createUser, createSession, findUserBySession } = await import('../../lib/auth-repository.ts');
const { register, login } = await import('../../lib/auth-api.ts');
const { hashPassword } = await import('../../lib/auth.ts');
const db = getPool();
after(() => db.end());
const concurrentAttemptKey = createHash('sha256').update('audit.concurrent@gmail.com').digest('hex');
await db.execute("DELETE FROM login_attempts WHERE email_hash = ?", [concurrentAttemptKey]);
await db.execute("DELETE FROM users WHERE email IN (?, ?, ?)", ['audit.atomic@gmail.com', 'audit.rotation@gmail.com', 'audit.concurrent@gmail.com']);
const origin = 'http://audit.test';
function request(path, input, cookie = '') {
  return new Request(origin + path, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(input) });
}

function serviceWithSessionStorageFailure() {
  return createAuthService({
    users: userRepository,
    sessions: sessionRepository,
    attempts: loginAttemptRepository,
    unitOfWork: {
      run: work => authUnitOfWork.run(repositories => work({
        ...repositories,
        sessions: {
          ...repositories.sessions,
          async create() { throw new Error('private storage detail'); },
        },
      })),
    },
    passwords: { hash: hashPassword, verify: async () => true },
  });
}

test('parallel invalid logins reserve the limit before password verification', async () => {
  let checks = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  const service = createAuthService({
    users: { findCredentials: () => ({ id: 'audit', passwordHash: 'hashed' }) },
    sessions: sessionRepository,
    attempts: loginAttemptRepository,
    unitOfWork: { run() { assert.fail('Invalid login must not change sessions'); } },
    passwords: { verify: async () => { checks++; await gate; return false; } },
  });
  const pending = Array.from({ length: 20 }, () => service.login({ email: 'audit.concurrent@gmail.com', password: 'wrong-password' }));
  release();
  const results = await Promise.all(pending);
  assert.equal(checks, 10);
  assert.equal(results.filter(result => result.reason === 'TOO_MANY_ATTEMPTS').length, 10);
  const [[attempt]] = await db.execute('SELECT failures FROM login_attempts WHERE email_hash = ?', [concurrentAttemptKey]);
  assert.equal(attempt.failures, 10);
});

test('registration rolls back the account when session storage fails and can be retried', async () => {
  const input = { fullName: 'Khách kiểm thử', email: 'audit.atomic@gmail.com', password: '12345678', passwordConfirmation: '12345678' };
  const service = serviceWithSessionStorageFailure();
  await assert.rejects(service.register(input), /private storage detail/);
  const [[afterRollback]] = await db.execute('SELECT count(*) n FROM users WHERE email=?', [input.email]);
  assert.equal(Number(afterRollback.n), 0);
  assert.equal((await register(request('/api/auth/register', input))).status, 201);
});

test('failed session rotation restores the old session and the login attempt counter', async () => {
  const email = 'audit.rotation@gmail.com';
  const user = await createUser({ fullName: 'Khách kiểm thử', email, passwordHash: await hashPassword('12345678') });
  const oldToken = await createSession(user.id);
  const attemptKey = createHash('sha256').update(email).digest('hex');
  await loginAttemptRepository.clear(email);
  const failing = serviceWithSessionStorageFailure();
  await assert.rejects(failing.login({ email, password: '12345678' }, oldToken), /private storage detail/);
  assert.equal((await findUserBySession(oldToken))?.id, user.id);
  const [[attemptAfterFailure]] = await db.execute('SELECT failures FROM login_attempts WHERE email_hash = ?', [attemptKey]);
  assert.equal(attemptAfterFailure?.failures, 1);
  const response = await login(request('/api/auth/login', { email, password: '12345678' }, `forme_session=${oldToken}`));
  assert.equal(response.status, 200);
  assert.equal(await findUserBySession(oldToken), null);
  const [attemptsAfterSuccess] = await db.execute('SELECT failures FROM login_attempts WHERE email_hash = ?', [attemptKey]);
  assert.equal(attemptsAfterSuccess.length, 0);
});
