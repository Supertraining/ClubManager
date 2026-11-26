import { CustomError } from './customError.Utils.js';

const failures = {
  '42501': [403, 'Tu cuenta no tiene permiso para esta operación en el club.'],
  '22023': [400, 'Revisá los datos y el horario que elegiste.'],
  '22007': [400, 'Ingresá una fecha y hora válidas.'],
  '22008': [400, 'Ingresá una fecha y hora válidas.'],
  '22003': [400, 'Revisá el valor numérico ingresado.'],
  '22P02': [400, 'Ingresá un valor válido.'],
  '23502': [400, 'Completá los datos obligatorios.'],
  '23514': [400, 'Revisá los datos ingresados.'],
  '23503': [409, 'El registro aún tiene datos relacionados.'],
  '23505': [409, 'Ya existe un registro con esos datos en este club.'],
  '23P01': [409, 'Ese horario ya está reservado.'],
  P0002: [404, 'No encontramos el registro en este club.'],
  PT409: [409, 'La operación no está disponible en el estado actual.'],
};

export function throwClubDbError(error) {
  const failure = failures[error.code];
  if (!failure) throw error;
  // RAISE EXCEPTION in our functions supplies actionable, static Spanish messages.
  const fromFunction = error.routine === 'exec_stmt_raise' && ['42501','22023','P0002','PT409'].includes(error.code);
  throw new CustomError(failure[0], fromFunction ? error.message : failure[1]);
}
