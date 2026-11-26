import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { changeIdentity } from '../../lib/session';
import { authApi, billingClient, privateAuth } from '../../lib/apiClient';
import { authError, rememberAuthReturn, passwordRules } from '../../lib/authLinks';
import { userStore } from '../../stores';
import './Subscribe.css';

const adminOrigin = import.meta.env.VITE_ADMIN_URL;
const states = { pending: 'Pendiente de pago', active: 'Activo', past_due: 'Período vencido', cancelled: 'Cancelado', expired: 'Borrador vencido' };

function adminLoginUrl(slug) {
  if (!adminOrigin) return null;
  try {
    const url = new URL('/clubes/' + encodeURIComponent(slug) + '/login', adminOrigin);
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (url.protocol === 'https:' || (local && url.protocol === 'http:')) return url.href;
  } catch {
    // An invalid panel origin leaves the link unavailable.
  }
  return null;
}

export default function Subscribe() {
  const [offer, setOffer] = useState(null);
  const identity = userStore(state => state.user.user);
  const sessionStatus = userStore(state => state.sessionStatus);
  const [contracts, setContracts] = useState({ owner: null, data: [] });
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [busy, setBusy] = useState(false);
  const [cancelId, setCancelId] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [pendingPayment, setPendingPayment] = useState(null);
  const account = useForm();
  const draft = useForm({ defaultValues: { name: '' } });
  const userId = identity?.id;

  useEffect(() => {
    const controller = new AbortController();
    billingClient.get('/offer', { signal: controller.signal, publicRead: true }).then(({ data }) => setOffer(data)).catch(error => {
      if (!controller.signal.aborted) setFeedback({ error: true, text: authError(error, 'No pudimos consultar la contratación. Volvé a intentarlo.') });
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    if (userId && offer?.available) billingClient.get('/clubs', { signal: controller.signal })
      .then(({ data }) => setContracts({ owner: userId, data }))
      .catch(error => { if (!controller.signal.aborted) setFeedback({ error: true, text: authError(error, 'No pudimos consultar la contratación. Volvé a intentarlo.') }); });
    return () => controller.abort();
  }, [userId, offer?.available]);

  const run = useCallback(async (callback) => {
    setBusy(true);
    setFeedback(null);
    try {
      await callback();
    } catch (error) {
      setFeedback({ error: true, text: authError(error, 'No pudimos completar la operación. Volvé a intentarlo.') });
    } finally {
      setBusy(false);
    }
  }, []);

  const signIn = ({ email, password, firstName, lastName, age, phone }) => run(async () => {
    if (creatingAccount) {
      await authApi.post('/register', { email, password, firstName, lastName, age: Number(age), phone });
      rememberAuthReturn();
      setCreatingAccount(false);
      setFeedback({ text: 'Revisá tu correo para confirmar la cuenta. Después ingresá para crear tu club.' });
    } else {
      const { data } = await authApi.post('/login', { email, password });
      changeIdentity(data.user);
    }
    account.reset();
  });

  const logout = () => run(async () => {
    await privateAuth.post('/logout');
    changeIdentity(null);
    setContracts({ owner: null, data: [] });
    setPendingPayment(null);
    setAttempt(null);
    setCancelId(null);
    draft.reset();
  });

  const storeContract = contract => {
    setContracts(previous => ({
      owner: userId,
      data: [contract, ...(previous.owner === userId ? previous.data.filter(row => row.clubId !== contract.clubId) : [])],
    }));
  };

  const createDraft = ({ name }) => run(async () => {
    const signature = JSON.stringify([userId, name.trim()]);
    const requestId = attempt?.signature === signature ? attempt.id : crypto.randomUUID();
    setAttempt({ signature, id: requestId });
    const { data: created } = await billingClient.post('/clubs', { name, requestId });
    storeContract(created);
    setAttempt(null);
    draft.reset();
  });

  async function copyLink(link) {
    try {
      await navigator.clipboard.writeText(link);
      setFeedback({ text: 'Enlace copiado.' });
    } catch {
      setFeedback({ error: true, text: 'Seleccioná la dirección y copiala manualmente.' });
    }
  }

  const change = (contract, action) => run(async () => {
    const paymentId = pendingPayment?.clubId === contract.clubId ? pendingPayment.id : crypto.randomUUID();
    if (action === 'simulate-payment') setPendingPayment({ clubId: contract.clubId, id: paymentId });
    const { data: updated } = await billingClient.post('/clubs/' + contract.clubId + '/' + action,
      action === 'simulate-payment' ? { paymentId } : {});
    storeContract(updated);
    if (action === 'simulate-payment') setPendingPayment(null);
    setCancelId(null);
  });

  const current = contracts.owner === userId ? contracts.data : [];
  const money = (amountMinor, currency) => new Intl.NumberFormat('es-AR', { style: 'currency', currency }).format(amountMinor / 100);
  return (
    <main className='subscribe container-xl'>
      <a href='/'>ClubManager</a>
      <h1>Contratá ClubManager</h1>
      {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
      {!offer && !feedback && <p role='status'>Cargando la oferta…</p>}
      {offer?.available === false && <p>La contratación todavía no está disponible.</p>}
      {offer?.available && <>
        <p>Oferta de prueba de {money(offer.amountMinor, offer.currency)} al mes. Los pagos de esta demo son simulados.</p>
        {sessionStatus === 'error' && <p role='alert'>No pudimos comprobar tu sesión. <button onClick={() => location.reload()}>Reintentar</button></p>}
        {sessionStatus === 'loading' ? <p role='status'>Comprobando tu sesión…</p> : !identity
          ? <form className='subscribe__form' onSubmit={account.handleSubmit(signIn)}>
            <h2>{creatingAccount ? 'Creá tu cuenta' : 'Iniciá sesión'}</h2>
            <label>Correo<input className='input' type='email' required autoComplete='email' {...account.register('email')} /></label>
            <label>Contraseña<input className='input' type='password' required {...(creatingAccount ? passwordRules : {})}
              autoComplete={creatingAccount ? 'new-password' : 'current-password'} {...account.register('password')} /></label>
            {creatingAccount && <>
              <small>{passwordRules.title}</small>
              <label>Nombre<input className='input' required maxLength={80} autoComplete='given-name' {...account.register('firstName')} /></label>
              <label>Apellido<input className='input' required maxLength={80} autoComplete='family-name' {...account.register('lastName')} /></label>
              <label>Edad<input className='input' type='number' required min={12} max={99} {...account.register('age')} /></label>
              <label>Teléfono<input className='input' type='tel' required maxLength={40} autoComplete='tel' {...account.register('phone')} /></label>
            </>}
            <a href='/recuperar-clave' onClick={rememberAuthReturn}>Olvidé mi contraseña</a>
            <a href='/reenviar-confirmacion' onClick={rememberAuthReturn}>Reenviar confirmación</a>
            <button className='btn btn--primary' disabled={busy}>{creatingAccount ? 'Crear cuenta' : 'Ingresar'}</button>
            <button className='btn btn--ghost' type='button' onClick={() => setCreatingAccount(!creatingAccount)}>
              {creatingAccount ? 'Ya tengo cuenta' : 'Crear una cuenta'}
            </button>
          </form>
          : <>
            <button className='btn btn--ghost' type='button' disabled={busy}
              onClick={logout}>Cerrar sesión</button>
            <form className='subscribe__form' onSubmit={draft.handleSubmit(createDraft)}>
              <h2>Creá tu club</h2>
              <label>Nombre del club
                <input className='input' required maxLength={100} {...draft.register('name')} />
              </label>
              <p>Vamos a crear el enlace de tu club al guardar.</p>
              <button className='btn btn--primary' disabled={busy}>Guardar borrador</button>
            </form>
            {current.map(contract => (
              <section className='subscribe__form' key={contract.clubId}>
                <h2>{contract.name}</h2>
                <p>{states[contract.status]} · {money(contract.amountMinor, contract.currency)} al mes</p>
                {contract.paidThrough && <p>Vigente hasta el {new Intl.DateTimeFormat('es-AR', { dateStyle: 'long', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(contract.paidThrough))}.</p>}
                {contract.status !== 'expired' && (contract.status !== 'cancelled' || contract.paidThrough) && (
                  <div className='subscribe__link-field'>
                    <strong>Enlace de tu club</strong>
                    <p>{window.location.origin}/clubes/{contract.slug}</p>
                    <p>{contract.paidThrough ? 'Compartí este enlace con tus socios.' : 'Vas a poder compartirlo con tus socios cuando actives el club.'}</p>
                    <button className='btn btn--ghost' type='button'
                      onClick={() => copyLink(window.location.origin + '/clubes/' + contract.slug)}>Copiar enlace</button>
                  </div>
                )}
                {contract.paidThrough && (
                  <div className='subscribe__club-actions'>
                    {adminLoginUrl(contract.slug) && (
                      <a className='btn btn--primary' href={adminLoginUrl(contract.slug)}>Abrir panel de administración</a>
                    )}
                    <a className='btn btn--ghost' href={'/clubes/' + contract.slug}>Abrir portal del club</a>
                  </div>
                )}
                {!['cancelled', 'expired'].includes(contract.status) && <>
                  <button className='btn btn--primary' disabled={busy} type='button'
                    onClick={() => change(contract, contract.checkoutReady ? 'simulate-payment' : 'checkout')}>
                    {contract.checkoutReady ? (contract.paidThrough ? 'Simular renovación' : 'Simular primer pago') : 'Preparar pago de prueba'}
                  </button>
                  {cancelId === contract.clubId
                    ? <button className='btn btn--ghost' type='button' disabled={busy} onClick={() => change(contract, 'cancel')}>Confirmar baja al vencimiento</button>
                    : <button className='btn btn--ghost' type='button' disabled={busy} onClick={() => setCancelId(contract.clubId)}>Solicitar baja</button>}
                </>}
              </section>
            ))}
          </>}
      </>}
    </main>
  );
}
