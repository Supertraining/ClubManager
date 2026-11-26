import { useCallback } from 'react';
import { useNotifications } from './useNotifications';
import { useAxiosInstance } from './useAxiosInstance';

import { authError } from '../lib/authLinks';

export const useReservesAPI = () => {
  const { notifyWarning, notifySuccess } = useNotifications();
  const axios = useAxiosInstance();

  const getMyReserves = useCallback(async () => {
    try {
      const { data } = await axios.get('/users/me/reserves');
      return data ?? [];
    } catch (error) {
      notifyWarning(`Hubo un problema: ${error?.response?.data?.message || error.message}`);
      return [];
    }
  }, [axios, notifyWarning]);

  /**
   * Create a reservation.
   * @param {string} courtName  - one of 'futbol' | 'paddle' | 'squash' | 'paleta'
   * @param {string} date       - 'YYYY-MM-DD'
   * @param {string} initialTime - 'HH:mm'
   * @param {string} finalTime   - 'HH:mm'
   * @param {boolean} [permanent]
   */
  const createReserve = useCallback(async (courtName, date, initialTime, finalTime, permanent = false) => {
    try {
      const { data } = await axios.put('/courts/reserve', {
        name: courtName,
        selectedDates: {
          date,
          initialTime,
          finalTime,
          permanent,
        },
      });
      notifySuccess('Reserva confirmada');
      return data;
    } catch (error) {
      notifyWarning(authError(error, 'No pudimos guardar la reserva. Volvé a consultar los horarios.'));
      return null;
    }
  }, [axios, notifySuccess, notifyWarning]);

  // No dispara toast de éxito: el copy depende del contexto ("se liberó tu
  // turno" en Mi cuenta, otra cosa en el panel), y así una sola llamada no
  // produce dos toasts apilados. El error sí se reporta acá, porque no hay
  // nadie más enterado del fallo.
  const deleteReserve = useCallback(async (reservationId) => {
    try {
      await axios.delete(`/users/reserves/${reservationId}`);
      return true;
    } catch (error) {
      notifyWarning(`Hubo un problema: ${error?.response?.data?.message || error.message}`);
      return false;
    }
  }, [axios, notifyWarning]);

  return {
    getMyReserves,
    createReserve,
    deleteReserve,
  };
};
