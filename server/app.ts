// HTTP API. Every response carries the demo clock in the X-Demo-Now header so
// the client can show the same time the rules use.
import express, { type NextFunction, type Request, type Response } from 'express';
import { HOUR_MS, MINUTE_MS } from '../shared/scoring';
import { DEMO_OTP, PERSONAS } from './seedData';
import { ApiError, Services } from './services';

export function createApp(svc: Services) {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('X-Demo-Now', String(svc.now()));
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const uid = (req: Request) => (req.header('x-user-id') || (req.query.userId as string) || '').trim();
  type Handler = (req: Request, res: Response) => unknown;
  const h = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
    try {
      const out = fn(req, res);
      if (!res.headersSent) res.json(out ?? { ok: true });
    } catch (e) {
      next(e);
    }
  };

  app.get('/api/health', h(() => ({ ok: true, now: svc.now() })));

  // -------------------------------------------------------------- read models
  app.get('/api/corridors', h(() => ({ now: svc.now(), corridors: svc.corridors() })));
  app.get('/api/corridors/:id/stops', h((req) => ({ now: svc.now(), stops: svc.stopsFor(String(req.params.id)) })));
  app.get('/api/stops/:id', h((req) => ({ now: svc.now(), stop: svc.stop(String(req.params.id)), ...svc.stopStats(String(req.params.id)) })));

  // -------------------------------------------------------------- users & OTP
  app.post('/api/users/anon', h(() => svc.createAnonUser()));
  app.get('/api/me', h((req) => svc.me(uid(req))));
  app.post('/api/otp/send', h((req) => svc.sendOtp(uid(req), req.body?.phone)));
  app.post('/api/otp/verify', h((req) => svc.verifyOtp(uid(req), req.body?.requestId, req.body?.code)));

  // -------------------------------------------------------------- trips
  app.post('/api/trips', h((req) => svc.startTrip(uid(req), req.body ?? {})));
  app.patch('/api/trips/:id', h((req) => svc.updateTrip(uid(req), String(req.params.id), req.body ?? {})));
  app.post('/api/trips/:id/position', h((req) => svc.reportPosition(uid(req), String(req.params.id), req.body?.km)));
  app.post('/api/trips/:id/compared', h((req) => svc.logCompare(uid(req), String(req.params.id), req.body ?? {})));
  app.post('/api/trips/:id/end', h((req) => svc.endTrip(uid(req), String(req.params.id))));

  // -------------------------------------------------------------- decide, check in, share
  app.post('/api/picks', h((req) => svc.pick(uid(req), req.body ?? {})));
  app.post('/api/checkins', h((req) => svc.submitCheckin(uid(req), req.body ?? {})));
  app.post('/api/share', h((req) => svc.logShare(uid(req), req.body ?? {})));
  app.post('/api/claims', h((req) => svc.claim(uid(req) || null, req.body ?? {})));
  app.post('/api/saved-trips', h((req) => svc.saveTrip(uid(req), req.body ?? {})));
  app.delete('/api/saved-trips/:id', h((req) => svc.deleteSavedTrip(uid(req), String(req.params.id))));

  // -------------------------------------------------------------- demo tools (not product features)
  app.get('/api/demo/state', h(() => {
    const start = svc.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'demo_start'");
    return {
      now: svc.now(),
      offsetMs: svc.clock.getOffset(),
      demoStart: start ? Number(start.value) : null,
      demoOtp: DEMO_OTP,
      personas: [
        { key: 'ria', id: PERSONAS.ria.id, label: 'Ria', blurb: 'Navigator · returning user' },
        { key: 'ananya', id: PERSONAS.ananya.id, label: 'Ananya', blurb: 'Safety-first · never checked in' },
        { key: 'new', id: null, label: 'New traveller', blurb: 'First open, no account' },
        { key: 'owner', id: PERSONAS.owner.id, label: 'Stop owner', blurb: 'Owns Lake View Dhaba' },
      ],
    };
  }));
  app.post('/api/demo/clock', h((req) => {
    const allowed: Record<string, number> = { dwell: 2 * MINUTE_MS + 1000, '6h': 6 * HOUR_MS, '24h': 24 * HOUR_MS };
    const step = String(req.body?.step ?? '');
    if (step === 'reset') {
      const start = svc.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'demo_start'");
      if (start) svc.clock.setNow(Number(start.value));
    } else if (allowed[step]) {
      svc.clock.advance(allowed[step]);
    } else {
      throw new ApiError(400, 'BAD_STEP', 'Unknown clock step.');
    }
    // X-Demo-Now was set before the change, so callers read `now` from the body.
    return { now: svc.now(), offsetMs: svc.clock.getOffset() };
  }));
  app.post('/api/demo/reset', h(() => {
    const { anchor } = svc.reset();
    return { ok: true, now: anchor };
  }));

  // -------------------------------------------------------------- admin
  app.get('/api/admin/metrics', h((req) => svc.metrics(req.query.scope === 'live' ? 'live' : 'all')));
  app.get('/api/admin/events', h((req) => ({
    now: svc.now(),
    events: svc.events({ after: Number(req.query.after ?? 0), limit: Number(req.query.limit ?? 80), scope: String(req.query.scope ?? 'all') }),
  })));
  app.get('/api/admin/events.csv', (_req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="saafstop-events.csv"');
    res.send(svc.eventsCsv());
  });
  app.get('/api/admin/moderation', h(() => ({ now: svc.now(), ...svc.moderation() })));
  app.post('/api/admin/reaudits/:id/resolve', h((req) => svc.resolveReaudit(String(req.params.id), req.body?.outcome === 'failed' ? 'failed' : 'passed')));

  app.use('/api', (_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'Unknown API route.')));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, ...err.extra } });
      return;
    }
    console.error(err);
    res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Something went wrong on our side.' } });
  });

  return app;
}
