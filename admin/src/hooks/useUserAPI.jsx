import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { changeIdentity } from '../lib/session';
import { authApi, privateAuth } from '../lib/apiClient';
import { useNotifications } from './useNotifications';
import { useAxiosInstance } from './useAxiosInstance';
import { userStore } from '../stores';

export const useUserAPI = () => {
  const { notifyWarning } = useNotifications();
  const axios = useAxiosInstance();
  const setProfile = userStore(state => state.setProfile);
  const navigate = useNavigate();

  const userLogin = useCallback(async ({ username, password }) => {
    const { data } = await authApi.post('/login', { email: username, password });
    changeIdentity(data.user);
    const { data: profile } = await axios.get('/users/me');
    if (!profile.isAdmin) throw Object.assign(new Error('Tu cuenta no administra este club.'), { status: 403 });
    setProfile(profile);
  }, [axios, setProfile]);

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
    try {
      const { data } = await axios.get(`/users/user/${id}`);
      return data;
    } catch (error) {
      notifyWarning(`Hubo un problema: ${error?.response?.data?.message || error.message}`);
      return null;
    }
  }, [axios, notifyWarning]);

  const updateUserById = useCallback(async (id, updates) => {
    const { data } = await axios.put(`/users/update/${id}`, updates);
    return data;
  }, [axios]);

  const deleteUserById = useCallback(async (id) => {
    try {
      await axios.delete(`/users/eliminar/${id}`);
    } catch (error) {
      const detail = error.response?.data;
      notifyWarning(detail?.message || (typeof detail === 'string' ? detail : error.message));
      throw error;
    }
  }, [axios, notifyWarning]);

  const closeSession = useCallback(async () => {
    try {
      await privateAuth.post('/logout');
      changeIdentity(null);
      navigate('/login', { replace: true });
    } catch {
      notifyWarning('No pudimos cerrar la sesión. Volvé a intentarlo.');
    }
  }, [navigate, notifyWarning]);

  return {
    userLogin,
    getAllUsers,
    getUserById,
    updateUserById,
    deleteUserById,
    closeSession,
  };
};
