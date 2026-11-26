export class AuthDAO {
  constructor(withDbContext) {
    this.withDbContext = withDbContext;
  }

  async first(sql, values) {
    const result = await this.withDbContext({}, db => db.query(sql, values));
    return result.rows[0];
  }

  async allowAttempt(bucket, limit) {
    const row = await this.first('SELECT club_private.count_auth_attempt($1, $2) AS allowed', [bucket, limit]);
    return row.allowed;
  }

  async register({ email, firstName, lastName, age, phone }, hash, tokenDigest) {
    const row = await this.first('SELECT club_private.register_account($1,$2,$3,$4,$5,$6,$7) AS created',
      [email, hash, firstName, lastName, age, phone, tokenDigest]);
    return row.created;
  }

  async issueToken(email, purpose, digest) {
    const row = await this.first('SELECT club_private.issue_email_token($1,$2,$3) AS issued', [email, purpose, digest]);
    return row.issued;
  }

  async consumeToken(digest, purpose, newHash = null) {
    const row = await this.first('SELECT club_private.consume_email_token($1,$2,$3) AS consumed', [digest, purpose, newHash]);
    return row.consumed;
  }

  credential(email) {
    return this.first('SELECT * FROM club_private.login_credential($1)', [email]);
  }

  async openSession(account, digest, previous) {
    const row = await this.first('SELECT club_private.open_session($1,$2,$3,$4) AS opened',
      [account.id, account.credential_version, digest, previous]);
    return row.opened;
  }

  session(digest) {
    return this.first('SELECT * FROM club_private.read_session($1)', [digest]);
  }

  closeSession(digest) {
    return this.first('SELECT club_private.close_session($1)', [digest]);
  }

  async changePassword(digest, account, hash) {
    const row = await this.first('SELECT club_private.change_password($1,$2,$3,$4) AS changed',
      [digest, account.id, account.credential_version, hash]);
    return row.changed;
  }
}
