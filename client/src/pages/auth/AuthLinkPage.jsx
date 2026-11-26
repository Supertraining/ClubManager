import { useLayoutEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { useForm } from 'react-hook-form';
import { publishSessionChange } from '../../lib/session';
import { authApi } from '../../lib/apiClient';
import { authDestination, authError, authFormPath, authReturn, passwordRules } from '../../lib/authLinks';
import '../login/Login.css';

const forms = {
  confirm: ['Confirmá tu correo', 'Confirmar correo', '/confirm-email'],
  reset: ['Restablecé tu contraseña', 'Guardar contraseña', '/password/reset'],
  resend: ['Reenviá la confirmación', 'Enviar enlace', '/resend-confirmation'],
  forgot: ['Recuperá tu cuenta', 'Enviar enlace', '/password/forgot'],
};

export default function AuthLinkPage({ mode }) {
  const [token, setToken] = useState(() => new URLSearchParams(location.hash.slice(1)).get('token'));
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(false);
  const { register, handleSubmit, formState: { isSubmitting } } = useForm();
  const [title, action, endpoint] = forms[mode];
  const consumesLink = mode === 'confirm' || mode === 'reset';

  useLayoutEffect(() => {
    if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
  }, []);

  const submit = async ({ email, password }) => {
    try {
      await authApi.post(endpoint, consumesLink ? { token, password } : { email, returnTo: authDestination() });
      if (mode === 'reset') publishSessionChange();
      setDone(true);
      setToken(null);
      setMessage(mode === 'confirm' ? 'Correo confirmado. Ya podés iniciar sesión.'
        : mode === 'reset' ? 'Contraseña actualizada. Iniciá sesión con la nueva contraseña.'
        : 'Si el correo corresponde a una cuenta que puede recibir el enlace, lo vas a encontrar en tu casilla.');
    } catch (error) {
      setMessage(authError(error, 'No pudimos completar la solicitud. Volvé a intentarlo.'));
    }
  };

  return <main className='auth-form-side'>
    <section className='auth-card'>
      <h1 className='auth-card__title'>{title}</h1>
      {message && <p role={done ? 'status' : 'alert'}>{message}</p>}
      {!done && (consumesLink && !token
        ? <p role='alert'>Falta el enlace del correo. Solicitá uno nuevo.</p>
        : <form className='auth-form' onSubmit={handleSubmit(submit)}>
          {!consumesLink && <label>Correo<input className='input' type='email' autoComplete='email' required {...register('email')} /></label>}
          {mode === 'reset' && <label>Nueva contraseña<input className='input' type='password' required
            autoComplete='new-password' {...passwordRules} {...register('password')} />
            <small>{passwordRules.title}</small></label>}
          <button type='submit' className='btn btn--primary btn--pill' disabled={isSubmitting}>{action}</button>
        </form>)}
      {consumesLink && !done && <a href={authFormPath(mode === 'confirm' ? '/reenviar-confirmacion' : '/recuperar-clave')}>Solicitar otro enlace</a>}
      <a className='btn btn--ghost btn--pill' href={authReturn()}>Volver al acceso</a>
    </section>
  </main>;
}

AuthLinkPage.propTypes = { mode: PropTypes.oneOf(Object.keys(forms)).isRequired };
