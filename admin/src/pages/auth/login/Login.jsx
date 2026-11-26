import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { useUserAPI } from '../../../hooks';
import { useState } from 'react';
import { clubBase, clubSlug } from '../../../lib/clubRoute';
import { authApi } from '../../../lib/apiClient';
import { useClub } from '../../../components/club/useClub';
import './login.css';

export default function Login() {
  const { club } = useClub();
  const navigate = useNavigate();
  const { userLogin } = useUserAPI();
  const [error, setError] = useState('');
  const [recovering, setRecovering] = useState(false);
  const [notice, setNotice] = useState('');
  const { register, handleSubmit, formState: { isSubmitting } } = useForm();

  const submit = async credentials => {
    setError('');
    setNotice('');
    try {
      if (recovering) {
        await authApi.post('/password/forgot', { email: credentials.username, clubSlug: clubBase ? clubSlug : undefined });
        setNotice('Si el correo tiene una cuenta verificada, vas a recibir el enlace para restablecer la contraseña.');
        return;
      }
      await userLogin(credentials);
      navigate('/home', { replace: true });
    } catch (failure) {
      const denied = failure.status === 403 || failure.response?.status === 403;
      setError(typeof failure.response?.data === 'string' ? failure.response.data : 'No pudimos conectar con el club. Volvé a intentarlo.');
      if (!recovering && denied) navigate('/failLogin', { replace: true });
    }
  };

  return (
    <main className='d-flex flex-column align-items-center login-container p-3'>
      <h1>{club.name}</h1>
      <form className='col-12 col-sm-8 col-lg-4 p-3 login-form' onSubmit={handleSubmit(submit)}>
        <h2>{recovering ? 'Recuperá tu cuenta' : 'Ingresá al panel'}</h2>
        <label className='form-label' htmlFor='club-admin-email'>Correo</label>
        <input id='club-admin-email' className='form-control mb-3' type='email' required autoComplete='username' {...register('username')} />
        {!recovering && <>
          <label className='form-label' htmlFor='club-admin-password'>Contraseña</label>
          <input id='club-admin-password' className='form-control mb-3' type='password' required autoComplete='current-password' {...register('password')} />
        </>}
        {notice && <p role='status'>{notice}</p>}
        {error && <p role='alert' className='text-danger'>{error}</p>}
        <button type='submit' className='btn btn-success w-100' disabled={isSubmitting}>{isSubmitting ? 'Enviando…' : recovering ? 'Enviar enlace' : 'Iniciá sesión'}</button>
        <button type='button' className='btn btn-link' disabled={isSubmitting} onClick={() => {
          setRecovering(!recovering);
          setNotice('');
          setError('');
        }}>{recovering ? 'Volver al acceso' : 'Olvidé mi contraseña'}</button>
      </form>
    </main>
  );
}
