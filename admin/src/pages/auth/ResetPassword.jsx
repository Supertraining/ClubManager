import { useLayoutEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { authApi } from '../../lib/apiClient';
import { clubPath } from '../../lib/clubRoute';
import { publishSessionChange } from '../../lib/session';

export default function ResetPassword() {
  const [token, setToken] = useState(() => new URLSearchParams(location.hash.slice(1)).get('token'));
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const { register, handleSubmit, formState: { isSubmitting } } = useForm();
  useLayoutEffect(() => {
    if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
  }, []);

  const reset = async ({ password }) => {
    try {
      await authApi.post('/password/reset', { token, password });
      publishSessionChange();
      setToken(null);
      setDone(true);
      setError('');
    } catch (failure) {
      setError(typeof failure.response?.data === 'string' ? failure.response.data : 'No pudimos guardar la contraseña. Volvé a intentarlo.');
    }
  };

  return <main className='container py-4'>
    <h1>Restablecé tu contraseña</h1>
    {error && <p role='alert'>{error}</p>}
    {done ? <p role='status'>Contraseña actualizada. Ya podés volver al panel.</p>
      : !token ? <p role='alert'>Falta el enlace del correo. Volvé al acceso y solicitá uno nuevo.</p>
        : <form className='col-12 col-md-6 mb-3' onSubmit={handleSubmit(reset)}>
          <label className='form-label' htmlFor='new-password'>Nueva contraseña</label>
          <input id='new-password' className='form-control' type='password' required autoComplete='new-password'
            minLength={8} maxLength={256} pattern='(?=.*[A-Z])(?=.*[0-9]).{8,256}' aria-describedby='password-help' {...register('password')} />
          <p id='password-help'>Usá al menos 8 caracteres, una mayúscula y un número.</p>
          <button className='btn btn-success' disabled={isSubmitting}>Guardar contraseña</button>
        </form>}
    <a className='btn btn-outline-primary' href={clubPath('/login')}>Volver al acceso</a>
  </main>;
}
