import { Router } from 'express';
import { IsAuthenticated } from '../middlewares/isAuthenticated.js';
import { readContracts, createDraft, changeContract } from '../modules/clubs/DAO/billing.js';
import { databaseUrl } from '../config/config.js';
import { CustomError } from '../utils/customError.Utils.js';

const router = Router();
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
const localPeers = new Set(['127.0.0.1', '::ffff:127.0.0.1', '::1']);
const simulationOffer = { available: true, mode: 'simulation', code: 'local-monthly', amountMinor: 123400, currency: 'ARS', frequency: 'month' };

export function isDisposableBillingDatabase(value) {
  const db = URL.parse(value ?? '');
  return Boolean(db && ['postgres:', 'postgresql:'].includes(db.protocol)
    && localHosts.has(db.hostname) && !db.search && /^\/\w+_test$/.test(db.pathname));
}

function simulationEnabled(req) {
  if (process.env.BILLING_LOCAL_SIMULATION !== '1' ||
      !['dev', 'test'].includes(process.env.NODE_ENV?.trim()) ||
      !localPeers.has(req.socket.remoteAddress) || !localHosts.has(req.hostname) ||
      Object.keys(req.headers).some(key => key === 'forwarded' || key.startsWith('x-forwarded-'))) return false;
  try {
    const origin = req.get('Origin');
    return (!origin || localHosts.has(new URL(origin).hostname)) && isDisposableBillingDatabase(databaseUrl);
  } catch {
    return false;
  }
}

function requireOffer(req, _res, next) {
  if (!simulationEnabled(req)) return next(new CustomError(503, 'La contratación todavía no está disponible.'));
  return next();
}

const handle = (operation) => (req, res, next) => {
  Promise.resolve().then(() => operation(req, res)).catch(next);
};

router.get('/offer', (req, res) => res.json(simulationEnabled(req) ? simulationOffer : { available: false }));
router.use(IsAuthenticated.requireSession, requireOffer);

router.get('/clubs', handle(async (req, res) => {
  res.json(await readContracts(req.user.id));
}));

router.post('/clubs', handle(async (req, res) => {
  const { name, requestId } = req.body ?? {};
  if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 100 ||
      typeof requestId !== 'string' || !uuid.test(requestId)) {
    throw CustomError.badRequest('Revisá el nombre del club e intentá de nuevo.');
  }
  res.json(await createDraft(req.user.id, requestId, name.trim(), simulationOffer.amountMinor));
}));

router.param('clubId', (_req, _res, next, id) => {
  if (!uuid.test(id)) return next(CustomError.notFound('Contratación no encontrada.'));
  return next();
});

router.get('/clubs/:clubId', handle(async (req, res) => {
  const [contract] = await readContracts(req.user.id, req.params.clubId);
  if (!contract) throw CustomError.notFound('Contratación no encontrada.');
  res.json(contract);
}));

for (const [route, action] of [['checkout', 'checkout'], ['simulate-payment', 'simulate_payment'], ['cancel', 'cancel']]) {
  router.post('/clubs/:clubId/' + route, handle(async (req, res) => {
    const paymentId = req.body?.paymentId;
    if (action === 'simulate_payment' && (typeof paymentId !== 'string' || !uuid.test(paymentId))) {
      throw CustomError.badRequest('El intento de pago necesita una referencia válida.');
    }
    res.json(await changeContract(req.user.id, req.params.clubId, action, action === 'simulate_payment' ? paymentId : null));
  }));
}

export default router;
