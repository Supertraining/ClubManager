import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { authApi } from '../lib/apiClient';
import { useNotifications } from './useNotifications';
import { useAxiosInstance } from './useAxiosInstance';
import { userStore as useUserStore } from '../stores';
import { authError, rememberAuthReturn } from '../lib/authLinks';

export const useUserAPI = () => {
  const { notifyWarning, notifyError } = useNotifications();
  const axios = useAxiosInstance();
  const setIdentity = useUserStore(state => state.setIdentity);
  const setProfile = useUserStore(state => state.setProfile);
  const navigate = useNavigate();

  const userLogin = useCallback(async ({ username, password }) => {
    try {
      const { data } = await authApi.post('/login', { email: username, password });
      setIdentity(data.user);
      return data.user;
    } catch (error) {
      notifyWarning(authError(error, 'No pudimos iniciar sesión. Volvé a intentarlo.'));
      throw error;
    }
  }, [setIdentity, notifyWarning]);

  const joinClub = useCallback(async () => {
    try {
      await axios.post('/memberships/join');
      const { data } = await axios.get('/users/me');
      setProfile(data);
    } catch (error) {
      notifyWarning(authError(error, 'No pudimos confirmar la inscripción. Volvé a intentarlo.'));
      throw error;
    }
  }, [axios, setProfile, notifyWarning]);

  const userRegister = useCallback(async ({ username, password, nombre, apellido, edad, telefono }) => {
    try {
      const { data } = await authApi.post('/register', {
        email: username, password, firstName: nombre, lastName: apellido, age: edad, phone: telefono,
      });
      rememberAuthReturn();
      return data;
    } catch (error) {
      notifyError(authError(error, 'No pudimos registrar tu cuenta. Revisá tus datos.'));
      throw error;
    }
  }, [notifyError]);

  const getAllUsers = useCallback(async () => {
    try {
      const { data } = await axios.get('/users/getAll');
      data.sort((a, b) => (a.last_name > b.last_name ? 1 : a.last_name < b.last_name ? -1 : 0));
      return data ?? [];
    } catch (error) {
      notifyWarning(`Hubo un problema: ${error?.response?.data?.message || error.message}`);
      return [];
    }
  }, [axios, notifyWarning]);

  const getUserById = useCallback(async (id) => {
    if (!id) return null;
    try {
      const { data } = await axios.get(`/users/user/${id}`);
      return data;
    } catch (error) {
      notifyWarning(`Hubo un problema: ${error?.response?.data?.message || error.message}`);
      return null;
    }
  }, [axios, notifyWarning]);

  const updateUserById = useCallback(async (id, updates) => {
    try {
      const { data } = await axios.put(`/users/update/${id}`, updates);
      return data;
    } catch (error) {
      notifyWarning(`Hubo un problema: ${error?.response?.data?.message || error.message}`);
      return null;
    }
  }, [axios, notifyWarning]);

  const deleteUserById = useCallback(async (id) => {
    try {
      await axios.delete(`/users/eliminar/${id}`);
    } catch (error) {
      notifyWarning(`Hubo un problema: ${error?.response?.data?.message || error.message}`);
    }
  }, [axios, notifyWarning]);

  const closeSession = useCallback(async () => {
    try {
      await authApi.post('/logout');
    } catch {
      notifyWarning('No pudimos cerrar la sesión. Volvé a intentarlo.');
      return;
    }
    setIdentity(null);
    navigate('/login', { replace: true });
  }, [setIdentity, navigate, notifyWarning]);

  return {
    userLogin,
    userRegister,
    joinClub,
    getAllUsers,
    getUserById,
    updateUserById,
    deleteUserById,
    closeSession,
  };
};
