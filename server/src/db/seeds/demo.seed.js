import { generateToken } from '../../utils/tokens.js';
import { hashPassword } from '../../utils/password.js';
import { ACADEMIC_STAFF, DEMO_STUDENT, DEMO_STUDENT_GRADUATING, FLOOR_LABELS, HOSTELS, MANAGEMENT, STAFF, STUDENT_REGISTRY } from './data/demo.data.js';

const roomNumberFor = (floor, index) => (floor === 0 ? `G0${index}` : `${floor}0${index}`);

async function upsertHostelStructure(client, adminId) {
  const hostelIds = {};
  const blockIds = {};
  const roomIds = {};
  let roomsCreated = 0;

  for (const hostel of HOSTELS) {
    let hostelId = (await client.query('SELECT id FROM hostels WHERE code = $1 AND deleted_at IS NULL', [hostel.code]))
      .rows[0]?.id;
    if (!hostelId) {
      hostelId = (
        await client.query(
          `INSERT INTO hostels (name, code, hostel_type, address, warden_name, warden_phone)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [hostel.name, hostel.code, hostel.type, hostel.address, hostel.wardenName, hostel.wardenPhone],
        )
      ).rows[0].id;
    }
    hostelIds[hostel.code] = hostelId;
    await client.query(
      `INSERT INTO hostel_qr_codes (hostel_id, token, generated_by)
       SELECT $1, $2, $3 WHERE NOT EXISTS (SELECT 1 FROM hostel_qr_codes WHERE hostel_id = $1 AND status <> 'revoked')`,
      [hostelId, generateToken(32), adminId],
    );

    for (const block of hostel.blocks) {
      let blockId = (
        await client.query('SELECT id FROM blocks WHERE hostel_id = $1 AND code = $2 AND deleted_at IS NULL', [
          hostelId,
          block.code,
        ])
      ).rows[0]?.id;
      if (!blockId) {
        blockId = (
          await client.query('INSERT INTO blocks (hostel_id, name, code) VALUES ($1, $2, $3) RETURNING id', [
            hostelId,
            block.name,
            block.code,
          ])
        ).rows[0].id;
      }
      blockIds[`${hostel.code}/${block.code}`] = blockId;

      for (let floor = 0; floor < block.floors; floor += 1) {
        let floorId = (
          await client.query('SELECT id FROM floors WHERE block_id = $1 AND floor_number = $2 AND deleted_at IS NULL', [
            blockId,
            floor,
          ])
        ).rows[0]?.id;
        if (!floorId) {
          floorId = (
            await client.query('INSERT INTO floors (block_id, floor_number, label) VALUES ($1, $2, $3) RETURNING id', [
              blockId,
              floor,
              FLOOR_LABELS[floor] ?? `Floor ${floor}`,
            ])
          ).rows[0].id;
        }

        for (let index = 1; index <= block.roomsPerFloor; index += 1) {
          const roomNumber = roomNumberFor(floor, index);
          let roomId = (
            await client.query('SELECT id FROM rooms WHERE block_id = $1 AND room_number = $2 AND deleted_at IS NULL', [
              blockId,
              roomNumber,
            ])
          ).rows[0]?.id;
          if (!roomId) {
            roomId = (
              await client.query(
                'INSERT INTO rooms (block_id, floor_id, room_number, capacity) VALUES ($1, $2, $3, $4) RETURNING id',
                [blockId, floorId, roomNumber, block.capacity],
              )
            ).rows[0].id;
            roomsCreated += 1;
            await client.query('INSERT INTO room_qr_codes (room_id, token, generated_by) VALUES ($1, $2, $3)', [
              roomId,
              generateToken(32),
              adminId,
            ]);
          }
          roomIds[`${hostel.code}/${block.code}/${roomNumber}`] = roomId;
        }
      }
    }
  }

  return { hostelIds, blockIds, roomIds, roomsCreated };
}

export async function seedDemo(client, { log, demoPassword }) {
  const adminId = (await client.query("SELECT user_id FROM admins ORDER BY admin_code LIMIT 1")).rows[0]?.user_id ?? null;
  const { hostelIds, blockIds, roomIds, roomsCreated } = await upsertHostelStructure(client, adminId);
  log(`   hostels: ${HOSTELS.length} (each with a QR code) · rooms: ${roomsCreated} created`);

  const accounts = [];
  const departmentId = async (code) => (await client.query('SELECT id FROM departments WHERE code = $1 AND deleted_at IS NULL', [code])).rows[0]?.id ?? null;

  // Management: wardens, estate manager, supervisors
  for (const person of MANAGEMENT) {
    const exists = await client.query('SELECT 1 FROM management_staff WHERE employee_code = $1', [person.code]);
    if (exists.rowCount) continue;
    const { rows } = await client.query(
      `INSERT INTO users (role, full_name, email, mobile, password_hash, password_changed_at)
       VALUES ($1, $2, $3, $4, $5, now()) RETURNING id`,
      [person.role, person.fullName, person.email, person.mobile, await hashPassword(demoPassword)],
    );
    const userId = rows[0].id;
    await client.query('INSERT INTO management_staff (user_id, role, employee_code, designation) VALUES ($1, $2, $3, $4)', [
      userId,
      person.role,
      person.code,
      person.designation,
    ]);
    for (const code of person.hostels ?? []) {
      await client.query('INSERT INTO management_hostel_scopes (user_id, hostel_id) VALUES ($1, $2)', [userId, hostelIds[code]]);
    }
    for (const code of person.departments ?? []) {
      await client.query('INSERT INTO management_department_scopes (user_id, department_id) VALUES ($1, $2)', [userId, await departmentId(code)]);
    }
    for (const code of person.defaultFor ?? []) {
      await client.query('UPDATE departments SET default_supervisor_id = $2 WHERE code = $1 AND default_supervisor_id IS NULL', [code, userId]);
    }
    accounts.push({ role: person.role, login: person.code, password: demoPassword, name: `${person.fullName} (${person.designation})` });
  }

  // Maintenance staff
  for (const member of STAFF) {
    const exists = await client.query('SELECT 1 FROM maintenance_staff WHERE staff_code = $1', [member.code]);
    if (exists.rowCount) {
      await client.query(
        `UPDATE maintenance_staff SET department_id = COALESCE(department_id, $2), specialization = COALESCE(specialization, $3) WHERE staff_code = $1`,
        [member.code, await departmentId(member.departmentCode), member.specialization],
      );
      continue;
    }
    const categoryId = (
      await client.query('SELECT id FROM complaint_categories WHERE name = $1 AND deleted_at IS NULL', [member.category])
    ).rows[0]?.id;
    const hostelId = member.hostel ? hostelIds[member.hostel] : null;
    const blockId = member.block ? blockIds[`${member.hostel}/${member.block}`] : null;
    const { rows } = await client.query(
      `INSERT INTO users (role, full_name, email, mobile, password_hash, password_changed_at)
       VALUES ('staff', $1, $2, $3, $4, now()) RETURNING id`,
      [member.fullName, member.email, member.mobile, await hashPassword(demoPassword)],
    );
    await client.query(
      `INSERT INTO maintenance_staff (user_id, staff_code, category_id, department, hostel_id, block_id, department_id, specialization)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [rows[0].id, member.code, categoryId, member.department, hostelId, blockId, await departmentId(member.departmentCode), member.specialization],
    );
    accounts.push({ role: 'staff', login: member.code, password: demoPassword, name: `${member.fullName} (${member.category})` });
  }

  // College roster
  for (const entry of STUDENT_REGISTRY) {
    await client.query(
      `INSERT INTO student_registry (register_number, full_name, department, academic_year, email, mobile, date_of_birth)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (register_number) DO NOTHING`,
      [entry.registerNumber, entry.fullName, entry.department, entry.academicYear, entry.email, entry.mobile, entry.dateOfBirth],
    );
  }
  log(`   student registry: ${STUDENT_REGISTRY.length} records`);

  // Academic departments for the demo roster (codes are demo values; real ones are set by an administrator).
  const DEMO_DEPARTMENT_CODES = {
    'Computer Science and Engineering': 'CSE', 'Information Technology': 'IT', 'Electronics and Communication Engineering': 'ECE',
    'Electrical and Electronics Engineering': 'EEE', 'Mechanical Engineering': 'MECH', 'Civil Engineering': 'CIVIL', Biotechnology: 'BT',
  };
  for (const name of [...new Set(STUDENT_REGISTRY.map((entry) => entry.department))]) {
    await client.query(
      `INSERT INTO academic_departments (name, code)
       SELECT $1::text, $2::text WHERE NOT EXISTS (SELECT 1 FROM academic_departments WHERE lower(name) = lower($1) AND deleted_at IS NULL)`,
      [name, DEMO_DEPARTMENT_CODES[name] ?? null],
    );
    await client.query('UPDATE academic_departments SET code = $2 WHERE lower(name) = lower($1) AND code IS NULL AND deleted_at IS NULL', [name, DEMO_DEPARTMENT_CODES[name] ?? null]);
  }

  // Outpass approvers and their assignments
  for (const person of ACADEMIC_STAFF) {
    if ((await client.query('SELECT 1 FROM management_staff WHERE employee_code = $1', [person.code])).rowCount) continue;
    const { rows } = await client.query(
      'INSERT INTO users (role, full_name, email, mobile, password_hash, password_changed_at) VALUES ($1, $2, $3, $4, $5, now()) RETURNING id',
      [person.role, person.fullName, person.email, person.mobile, await hashPassword(demoPassword)],
    );
    const userId = rows[0].id;
    await client.query('INSERT INTO management_staff (user_id, role, employee_code, designation) VALUES ($1, $2, $3, $4)', [userId, person.role, person.code, person.designation]);
    const academicId = async (name) => (await client.query('SELECT id FROM academic_departments WHERE lower(name) = lower($1) AND deleted_at IS NULL', [name])).rows[0].id;
    // An assignment made by an administrator always wins over the demo one.
    for (const [department, year] of person.classes ?? []) {
      await client.query('INSERT INTO mentor_assignments (mentor_id, department_id, academic_year) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [userId, await academicId(department), year]);
    }
    for (const department of person.departments ?? []) {
      await client.query('INSERT INTO hod_assignments (hod_id, department_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [userId, await academicId(department)]);
    }
    if (person.school) {
      await client.query('INSERT INTO schools (name, code) VALUES ($1, $2) ON CONFLICT DO NOTHING', [person.school.name, person.school.code]);
      const schoolId = (await client.query('SELECT id FROM schools WHERE code = $1 AND deleted_at IS NULL', [person.school.code])).rows[0].id;
      for (const name of new Set(STUDENT_REGISTRY.map((entry) => entry.department))) {
        await client.query('UPDATE academic_departments SET school_id = $1 WHERE id = $2 AND school_id IS NULL', [schoolId, await academicId(name)]);
      }
      const table = person.role === 'ad' ? 'ad_assignments (ad_id' : 'dean_assignments (dean_id';
      await client.query(`INSERT INTO ${table}, school_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [userId, schoolId]);
    }
    accounts.push({ role: person.role, login: person.code, password: demoPassword, name: `${person.fullName} (${person.designation})` });
  }

  // Registered students (one active, one close to graduation)
  for (const demo of [DEMO_STUDENT, DEMO_STUDENT_GRADUATING]) {
    const studentExists = await client.query('SELECT 1 FROM students WHERE register_number = $1', [demo.registerNumber]);
    if (studentExists.rowCount) continue;
    const registry = (await client.query('SELECT * FROM student_registry WHERE register_number = $1', [demo.registerNumber])).rows[0];
    const { rows } = await client.query(
      `INSERT INTO users (role, full_name, email, mobile, password_hash, password_changed_at)
       VALUES ('student', $1, $2, $3, $4, now()) RETURNING id`,
      [registry.full_name, registry.email, registry.mobile, await hashPassword(demoPassword)],
    );
    const userId = rows[0].id;
    await client.query(
      `INSERT INTO students (user_id, register_number, department, academic_year, registry_id, verification_method, verified_at,
                             course, admission_year, expected_graduation_date)
       VALUES ($1, $2, $3, $4, $5, 'admin', now(), $6, $7, $8)`,
      [userId, registry.register_number, registry.department, registry.academic_year, registry.id, demo.course, demo.admissionYear, demo.expectedGraduationDate],
    );
    const roomId = roomIds[`${demo.hostel}/${demo.block}/${demo.room}`];
    await client.query(
      `INSERT INTO room_assignments (student_id, room_id, source, assigned_by) VALUES ($1, $2, 'admin_assignment', $3)`,
      [userId, roomId, adminId],
    );
    accounts.push({ role: 'student', login: registry.register_number, password: demoPassword, name: registry.full_name });
  }

  return accounts;
}
