import './failLogin.css';
import { Link } from 'react-router-dom';
import { useUserAPI } from '../../../hooks';

export default function FailLogin() {
  const { closeSession } = useUserAPI();
  return <main className='col-12 d-flex justify-content-center align-items-center failLogin-container'>
    <section className='alert alert-danger m-auto d-flex flex-column text-center p-5'>
      <h1>Tu cuenta no administra este club.</h1>
      <p>Podés ingresar con una cuenta administradora o cerrar tu sesión.</p>
      <Link to='/login' className='btn btn-outline-primary my-2'>Ingresar con otra cuenta</Link>
      <button className='btn btn-outline-secondary' onClick={closeSession}>Cerrar sesión</button>
    </section>
  </main>;
}
