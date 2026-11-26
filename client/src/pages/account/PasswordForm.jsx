import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { privateAuth, readSession } from '../../lib/apiClient';
import { authError, passwordRules } from '../../lib/authLinks';
import { changeIdentity } from '../../lib/session';
import { useNotifications } from '../../hooks/useNotifications';

export default function PasswordForm() {
  const navigate = useNavigate();
  const { notifySuccess } = useNotifications();
  const [feedback, setFeedback] = useState(null);
  const { register, handleSubmit, reset, formState: { isSubmitting } } = useForm();

  const submit = async ({ currentPassword, password, repeatedPassword }) => {
    if (password !== repeatedPassword) {
      setFeedback({ error: true, text: 'Las contraseñas tienen que coincidir.' });
      return;
    }
    try {
      await privateAuth.put('/password', { currentPassword, password }, { checkPassword: true });
      reset();
      changeIdentity(null);
      notifySuccess('Contraseña actualizada. Iniciá sesión con tu nueva clave.');
      navigate('/login', { replace: true });
    } catch (error) {
      if (error.response?.status === 401) {
        // This endpoint uses 401 for both a wrong current password and an expired session.
        try {
          if (!await readSession()) {
            changeIdentity(null);
            navigate('/login', { replace: true });
            return;
          }
          setFeedback({ error: true, text: 'Revisá tu contraseña actual y volvé a intentarlo.' });
          return;
        } catch { /* Keep the form available if the session check failed. */ }
      }
      setFeedback({ error: true, text: authError(error, 'No pudimos actualizar tu contraseña. Volvé a intentarlo.') });
    }
  };

  return (
    <details className='account-reserves card-soft p-4 mb-3'>
      <summary>Cambiar contraseña</summary>
      <form className='d-grid gap-3 mt-3' onSubmit={handleSubmit(submit)}>
        <p>Vas a usar la misma contraseña en todos los clubes de tu cuenta.</p>
        <label>Contraseña actual
          <input type='password' className='input' required autoComplete='current-password' {...register('currentPassword')} />
        </label>
        <label>Nueva contraseña
          <input type='password' className='input' required {...passwordRules} autoComplete='new-password' {...register('password')} />
          <small>{passwordRules.title}</small>
        </label>
        <label>Repetí la nueva contraseña
          <input type='password' className='input' required minLength={8} autoComplete='new-password' {...register('repeatedPassword')} />
        </label>
        {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
        <button className='btn btn--primary btn--pill' type='submit' disabled={isSubmitting}>
          {isSubmitting ? 'Guardando…' : 'Actualizar contraseña'}
        </button>
      </form>
    </details>
  );
}
