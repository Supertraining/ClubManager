import { clubQuery } from '../../../core/dao/clubQuery.js';
import { CustomError } from '../../../utils/customError.Utils.js';

function parseDate(value) {
  const parsed = new Date(value);
  if (!value || Number.isNaN(parsed.getTime())) throw CustomError.badRequest('Ingresá una fecha y hora válidas para el evento.');
  return parsed.toISOString();
}

function mapFields(data) {
  const row = {
    type: data.type ?? data.evento,
    client_first_name: data.client_first_name ?? data.nombre,
    client_last_name: data.client_last_name ?? data.apellido,
    client_phone: data.client_phone ?? data.telefono,
    adults: data.adults ?? data.adultos,
    kids: data.kids ?? data.menores,
    start_time: data.start_time ?? data.date ?? data.horaInicia,
    end_time: data.end_time ?? data.horaFinaliza,
    service_option: data.service_option ?? data.opcion,
    extra_hours: data.extra_hours ?? data.horasAdicional,
    extra_staff: data.extra_staff ?? data.camareraAdicional,
    comments: data.comments ?? data.comentarios,
    deposit: data.deposit ?? data.seña,
    status: data.status ?? (typeof data.saldado === 'boolean' ? (data.saldado ? 'saldado' : 'pendiente') : undefined),
    calendar_data: data.calendar_data ?? data.calendarData,
  };
  for (const field of ['start_time', 'end_time']) {
    if (row[field] !== undefined) row[field] = parseDate(row[field]);
  }
  for (const field of ['adults', 'kids']) {
    if (row[field] === '') delete row[field];
  }
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined));
}

export default class EventDAO {
  getAllEvents(clubId, actorId) {
    return clubQuery(clubId,actorId,'SELECT * FROM public.events WHERE club_id=$1 ORDER BY start_time',[clubId]);
  }

  async getEventById(id, clubId, actorId) {
    const [event] = await clubQuery(clubId,actorId,'SELECT * FROM public.events WHERE club_id=$1 AND id=$2',[clubId,id]);
    return event;
  }

  async insertEvent(input, clubId, actorId) {
    const fields = { adults: 0, kids: 0, service_option: '', status: 'pendiente', calendar_data: [], ...mapFields(input) };
    const [event] = await clubQuery(clubId,actorId, `INSERT INTO public.events
      (club_id,created_by,type,client_first_name,client_last_name,client_phone,adults,kids,start_time,end_time,service_option,extra_hours,extra_staff,comments,deposit,status,calendar_data)
      SELECT $1,$2,e.type,e.client_first_name,e.client_last_name,e.client_phone,e.adults,e.kids,e.start_time,e.end_time,e.service_option,e.extra_hours,e.extra_staff,e.comments,e.deposit,e.status,e.calendar_data
      FROM jsonb_populate_record(null::public.events,$3::jsonb) e RETURNING *`, [clubId,actorId,fields]);
    return event;
  }

  async updateEvent(input, clubId, actorId) {
    const fields = mapFields(input);
    const [event] = await clubQuery(clubId,actorId, `UPDATE public.events AS current SET
      (type,client_first_name,client_last_name,client_phone,adults,kids,start_time,end_time,service_option,extra_hours,extra_staff,comments,deposit,status,calendar_data) =
      (SELECT e.type,e.client_first_name,e.client_last_name,e.client_phone,e.adults,e.kids,e.start_time,e.end_time,e.service_option,e.extra_hours,e.extra_staff,e.comments,e.deposit,e.status,e.calendar_data
        FROM jsonb_populate_record(current,$3::jsonb) e)
      WHERE current.club_id=$1 AND current.id=$2 RETURNING *`, [clubId,input.id,fields]);
    return event;
  }

  async deleteEvent(id, clubId, actorId) {
    const rows = await clubQuery(clubId,actorId,'DELETE FROM public.events WHERE club_id=$1 AND id=$2 RETURNING id',[clubId,id]);
    return { deletedCount: rows.length };
  }

  static getInstance() { return this.instance ??= new EventDAO(); }
}
