import express, { Router } from 'express';
import request from 'supertest';
import { uuidParam } from '../src/middleware/params.middleware';
import { errorMiddleware } from '../src/middleware/error.middleware';

const ID = '3f2b8c1e-9a4d-4e6f-8b2a-1c5d7e9f0a3b';

function app() {
  const router = Router();
  router.param('id', uuidParam('Dossier de naissance'));
  router.get('/drafts', (_req, res) => { res.json({ route: 'drafts' }); });
  router.get('/:id', (req, res) => { res.json({ id: req.params.id }); });
  router.get('/:id/raw', () => { throw Object.assign(new Error('invalid input syntax for type uuid: "x"'), { code: '22P02' }); });
  const a = express();
  a.use('/api/births', router);
  a.use(errorMiddleware);
  return a;
}

describe(':id parameters', () => {
  it('answers 404, not 500, for an id that is not a UUID (GET /api/births/stats)', async () => {
    const res = await request(app()).get('/api/births/stats');
    expect(res.status).toBe(404);
    expect(res.body.error).toEqual({ code: 'NOT_FOUND', message: 'Dossier de naissance introuvable' });
  });

  it('passes a UUID through, and leaves fixed routes alone', async () => {
    expect((await request(app()).get(`/api/births/${ID}`)).body).toEqual({ id: ID });
    expect((await request(app()).get('/api/births/drafts')).body).toEqual({ route: 'drafts' });
  });

  it("turns PostgreSQL's malformed-value error into a 400", async () => {
    const res = await request(app()).get(`/api/births/${ID}/raw`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
