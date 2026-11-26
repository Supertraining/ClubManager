import nodemailer from 'nodemailer';
import { Logger } from '../../../utils/logger.js';
import { gmailPass, gmailPort, gmailService, gmailUser } from '../../../config/config.js';

const authMailLogger = Logger.level();
const transport = gmailUser && gmailPass
  ? nodemailer.createTransport({
      service: gmailService,
      port: gmailPort,
      auth: { user: gmailUser, pass: gmailPass },
    })
  : null;

export class UserNotifications {
  constructor(mailer = transport) {
    this.mailer = mailer;
  }

  async sendAuthLink(to, purpose, link) {
    try {
      if (!this.mailer) throw new Error('Missing mail transport');
      const confirm = purpose === 'confirm';
      await this.mailer.sendMail({
        from: { name: 'ClubManager', address: gmailUser },
        to,
        subject: confirm ? 'Confirmá tu correo en ClubManager' : 'Restablecé tu contraseña de ClubManager',
        text: (confirm ? 'Confirmá tu correo con este enlace' : 'Elegí una contraseña nueva con este enlace') + '\n' + link,
      });
    } catch {
      // SMTP errors can contain the full message, including the one-time credential.
      authMailLogger.warn('No se pudo enviar el correo de autenticación.', { purpose });
    }
  }

  async emailNewUserNotification(to) {
    await this.mailer?.sendMail({
      from: { name: 'Club Ranelagh', address: gmailUser },
      to,
      subject: 'Te damos la bienvenida al Club Ranelagh',
      text: 'Ya podés entrar a ClubManager para consultar las actividades y reservar una cancha.',
    });
  }

  async emailPasswordChangedNotification(to) {
    await this.mailer?.sendMail({
      from: { name: 'Club Ranelagh', address: gmailUser },
      to,
      subject: 'Cambió tu contraseña de ClubManager',
      text: 'Se actualizó tu contraseña. Si no esperabas este cambio, ponete en contacto con el club.',
    });
  }
}
