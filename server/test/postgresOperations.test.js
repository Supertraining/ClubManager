import assert from 'node:assert/strict';
import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { describeClub, clubs, ownerQuery, request, send, testAccounts } from './support/apiFixture.js';

describeClub('PostgreSQL club operations', () => {
  it('installs scoped booking with database-enforced exclusion', async () => {
    const client = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await client.connect();
    try {
      const { rows: [schema] } = await client.query(`
        SELECT to_regprocedure('public.book_club_court(uuid,text,date,integer,integer,uuid,boolean)') IS NOT NULL AS booking,
               EXISTS (SELECT FROM pg_constraint WHERE conname = 'reservations_no_overlap' AND contype = 'x') AS exclusion`);
      assert.deepEqual(schema, { booking: true, exclusion: true });
    } finally {
      await client.end();
    }
  });

  for (const file of ['clubs', 'permissions', 'billing', 'billingPrivileges']) {
    it('runs ' + file + ' SQL assertions as the application role', async () => {
      const sql = await readFile(new URL('./sql/' + file + '.test.sql', import.meta.url), 'utf8');
      const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
      await db.connect();
      try {
        await db.query('BEGIN');
        await db.query('SET LOCAL plpgsql.check_asserts = on');
        const { rows: [activity] } = await ownerQuery('SELECT id FROM public.activities WHERE club_id=$1', [clubs.second]);
        const settings = {
          'clubmanager.actor_id': testAccounts.admin.id, 'clubmanager.request_club_id': clubs.first,
          'fixture.other_club': clubs.second, 'fixture.member': testAccounts.member.id,
          'fixture.visitor': testAccounts.visitor.id, 'fixture.other_activity': activity.id,
        };
        for (const [key,value] of Object.entries(settings)) await db.query('SELECT set_config($1,$2,true)', [key,value]);
        await db.query(sql);
      } finally {
        await db.query('ROLLBACK');
        await db.end();
      }
    });
  }

  it('isolates membership enrollment, verified invitations and suspension', async () => {
    const { member, visitor } = testAccounts;
    const join = '/clubs/club-prueba/memberships/join';
    const invite = '/clubs/club-prueba/memberships/invitations';
    assert.equal((await send(join, {}, visitor.cookie)).status, 403);
    assert.equal((await send(invite, { email: 'another@example.test' }, member.cookie)).status, 202);
    assert.equal((await send(join, {}, visitor.cookie)).status, 403);
    assert.equal((await send(invite, { email: visitor.email.toUpperCase() }, member.cookie)).status, 202);
    await ownerQuery('UPDATE club_private.accounts SET email_verified_at=null WHERE id=$1', [visitor.id]);
    try {
      const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
      await db.connect();
      try {
        await db.query('BEGIN');
        await db.query("SELECT set_config('clubmanager.actor_id',$1,true),set_config('clubmanager.request_club_id',$2,true)", [visitor.id,clubs.second]);
        await assert.rejects(db.query('SELECT public.join_club($1)', [clubs.second]), { code: '42501' });
      } finally { await db.end(); }
    } finally { await ownerQuery('UPDATE club_private.accounts SET email_verified_at=now() WHERE id=$1',[visitor.id]); }
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await send(join, {}, visitor.cookie);
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { role: 'socio', isAdmin: false });
    }
    assert.equal((await request('/clubs/club-prueba/users/eliminar/' + visitor.id, { method: 'DELETE', cookie: member.cookie })).status, 200);
    assert.equal((await request('/clubs/club-prueba/users/me', { cookie: visitor.cookie })).status, 403);
    assert.equal((await send(join, {}, visitor.cookie)).status, 403);
  });

  it('serializes overlapping HTTP bookings and shows public occupancy and nested private reservations', async function () {
    this.timeout(10000);
    const actors = [testAccounts.admin,testAccounts.member];
    const { rows: [date] } = await ownerQuery("SELECT ((now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date+1)::text AS day");
    const booking = { courtSlug: 'futbol', localDate: date.day, startMin: 1380, durationMin: 60 };
    await ownerQuery('BEGIN');
    await ownerQuery('LOCK public.reservations IN SHARE MODE');
    const pending = Promise.all(actors.map(account => send('/courts/reserve', booking, account.cookie,'PUT')));
    let writers = 0;
    try {
      for (let i=0; i<100 && writers<2; i++) {
        const { rows: [locks] } = await ownerQuery(`SELECT count(DISTINCT pid)::int AS writers FROM pg_locks
          WHERE relation='public.reservations'::regclass AND NOT granted AND mode='RowExclusiveLock'`);
        writers = locks.writers;
        if (writers<2) await delay(20);
      }
    } finally { await ownerQuery('ROLLBACK'); }
    const responses = await pending;
    assert.equal(writers,2,'Both native connections reached the insert before releasing the barrier');
    assert.deepEqual(responses.map(r => r.status).sort(), [200,409]);
    const winner = responses.findIndex(r => r.status === 200);
    const row = await responses[winner].json();
    assert.equal(row.user_id, actors[winner].id);
    assert.equal(row.reservation_date,date.day);
    const path = '/courts/futbol/availability?from=' + date.day + '&days=1';
    const [publicSlot] = await (await request(path)).json();
    assert.deepEqual(Object.keys(publicSlot).sort(),['endTime','mine','startTime']);
    assert.equal(publicSlot.mine,false);
    const [ownSlot] = await (await request(path,{cookie:actors[winner].cookie})).json();
    assert.equal(ownSlot.mine,true);
    const [reservation] = await (await request('/users/me/reserves',{cookie:actors[winner].cookie})).json();
    assert.equal(reservation.id,row.id);
    assert.equal(reservation.reservation_date,date.day);
    assert.deepEqual(reservation.court,{ name: 'futbol', display_name: 'Fútbol' });
    assert.equal((await request('/clubs/club-prueba/users/reserves/' + row.id,{ method:'DELETE',cookie:testAccounts.member.cookie })).status,404);
    assert.equal((await request('/users/reserves/' + row.id,{ method:'DELETE',cookie:actors[winner].cookie })).status,200);
    assert.deepEqual(await (await request(path)).json(),[]);
  });

  it('supports management DTOs for events, court schedules, club settings and activity categories', async () => {
    const { cookie } = testAccounts.admin;
    const court = await send('/courts/createCourt',{ slug:'prueba-api',sport:'tenis',displayName:'Prueba',
      hours:[{ weekday:1,openMin:600,closeMin:780 }] },cookie);
    assert.equal(court.status,200,await court.text());
    const courts = await (await request('/courts')).json();
    assert.deepEqual(courts.find(c => c.slug==='prueba-api').hours,[{weekday:1,openMin:600,closeMin:780}]);
    const settings = await send('/clubs/ranelagh/settings',{ logoUrl:'https://example.test/club.png' },cookie,'PUT');
    assert.equal(settings.status,200);
    assert.equal((await settings.json()).logoUrl,'https://example.test/club.png');
    const contact = await send('/clubs/ranelagh/settings',{logoUrl:null,contact:{address:'Calle de prueba'}},cookie,'PUT');
    assert.equal((await contact.json()).logoUrl,null);
    const activity = await send('/activities/save',{activity:'Actividad nueva',description:'Prueba',img:'x',imgText:'x',
      category:[{name:'Inicial',age_range:'16+',days:'Lunes',schedule:'18:00'}]},cookie);
    assert.equal(activity.status,200);
    const {id} = await activity.json();
    const details = await request('/activities/getById/' + id,{cookie});
    assert.equal(details.status,200);
    assert.equal((await details.json()).category[0].name,'Inicial');
    const evt = await send('/events/createEvent',{ evento:'Cumple',nombre:'Ana',apellido:'Prueba',telefono:'1100',
      horaInicia:'2030-01-01T10:00:00Z',horaFinaliza:'2030-01-01T12:00:00Z',calendarData:[{ title:'Fiesta' }] },cookie);
    assert.equal(evt.status,201);
    const created = await evt.json();
    const changed = await send('/events/updateEvent',{id:created.id,adultos:12},cookie,'PUT');
    assert.equal(changed.status,200);
    assert.equal((await changed.json()).adults,12);
    assert.equal((await request('/clubs/club-prueba/events/eventById/'+created.id,{cookie:testAccounts.member.cookie})).status,404);
  });

  it('preserves paid coverage and blocks new writes after expiration', async () => {
    const { cookie } = testAccounts.admin;
    process.env.BILLING_LOCAL_SIMULATION = '1';
    try {
      assert.equal((await (await request('/billing/offer')).json()).available,true);
      assert.equal((await (await request('/billing/offer',{ headers: { 'X-Forwarded-For':'203.0.113.2' } })).json()).available,false);
      process.env.NODE_ENV='prod';
      try { assert.deepEqual(await (await request('/billing/offer')).json(),{available:false}); }
      finally { process.env.NODE_ENV='test'; }
      const payload = { name:'Club sintético',requestId:randomUUID() };
      const drafts = await Promise.all([1,2].map(() => send('/billing/clubs',payload,cookie)));
      assert.deepEqual(drafts.map(r => r.status),[200,200]);
      const [draft,duplicate] = await Promise.all(drafts.map(r => r.json()));
      assert.deepEqual(draft,duplicate);
      const path = '/billing/clubs/'+draft.clubId;
      assert.equal((await request(path,{cookie:testAccounts.member.cookie})).status,404);
      assert.equal((await send(path+'/checkout',{},cookie)).status,200);
      const paymentId = randomUUID();
      const [one,two] = await Promise.all([1,2].map(async () => (await send(path+'/simulate-payment',{paymentId},cookie)).json()));
      assert.equal(one.status,'active');
      assert.deepEqual(one,two);
      const clubPath='/clubs/'+draft.slug;
      const court=await send(clubPath+'/courts/createCourt',{slug:'tenis',hours:Array.from({length:7},(_,weekday)=>({weekday,openMin:540,closeMin:1440}))},cookie);
      assert.equal(court.status,200);
      const { rows:[date] } = await ownerQuery("SELECT ((now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date+1)::text AS day");
      const body={courtSlug:'tenis',localDate:date.day,startMin:600,durationMin:60};
      const reserve=await send(clubPath+'/courts/reserve',body,cookie,'PUT');
      assert.equal(reserve.status,200);
      const booked=await reserve.json();
      await ownerQuery("UPDATE public.clubs SET paid_through=now()-interval '1 hour' WHERE id=$1",[draft.clubId]);
      assert.equal((await (await request(clubPath)).json()).readOnly,true);
      assert.equal((await send(clubPath+'/courts/reserve',{...body,startMin:660},cookie,'PUT')).status,409);
      const edit=await send(clubPath+'/settings',{name:'Otro'},cookie,'PUT');
      assert.equal(edit.status,403);
      assert.equal((await request(clubPath+'/users/reserves/'+booked.id,{method:'DELETE',cookie})).status,200);
    } finally { delete process.env.BILLING_LOCAL_SIMULATION; }
  });
  it('preserves profile update time, local roster edits and private cache controls', async () => {
    const { member, admin, visitor } = testAccounts;
    const me = await request('/users/me', {cookie:member.cookie});
    const before = await me.json();
    const ownEdit = await send('/users/update/'+member.id,{first_name:'Socio actualizado'},member.cookie,'PUT');
    assert.equal(ownEdit.status,200);
    const own = await ownEdit.json();
    assert.ok(Date.parse(own.updated_at)>Date.parse(before.updated_at),'Profile updated_at must advance');
    assert.equal(own.first_name,'Socio actualizado');
    const localEdit = await send('/users/update/'+member.id,{nombre:'Padrón local'},admin.cookie,'PUT');
    assert.equal(localEdit.status,200);
    assert.equal((await localEdit.json()).first_name,'Padrón local');
    assert.equal((await (await request('/clubs/club-prueba/users/me',{cookie:member.cookie})).json()).first_name,'Socio actualizado');
    assert.equal((await send('/users/update/'+visitor.id,{nombre:'Otra'},admin.cookie,'PUT')).status,404);
    assert.equal(me.headers.get('cache-control'),'no-store');
    assert.equal((await request('/courts/futbol/availability')).headers.get('cache-control'),'no-store');
    const retired = await send('/users/update',{},admin.cookie,'PUT');
    assert.equal(retired.status,410);
    const other = await send('/users/reserves/usuario',{court:'futbol',weekday:1,date:'2030-01-01',initialTime:'10:00',finalTime:'11:00',id:member.id,permanent:false},member.cookie,'PUT');
    assert.equal(other.status,410);
  });

});
