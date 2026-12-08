/**
 * Import field dictionary. `key` is the internal field; `aliases` are the
 * approved spreadsheet header variations (compared after normaliseHeader()).
 * Keep this list in sync with FIELD_MAPPING.md.
 */
export const FIELDS = Object.freeze([
  { key: 'full_name', label: 'Full name', required: true, type: 'name',
    aliases: ['student name', 'name', 'full name', 'student full name', 'name of the student', 'candidate name'] },
  { key: 'register_number', label: 'Register number', required: true, type: 'identifier',
    aliases: ['register number', 'register no', 'reg no', 'reg number', 'registration number', 'registration no', 'regd no'] },
  { key: 'email', label: 'Email', required: true, type: 'email',
    aliases: ['email', 'email id', 'email address', 'student email', 'mail id', 'mail', 'e mail', 'college email', 'student email id'] },
  { key: 'mobile', label: 'Phone number', required: true, type: 'phone',
    aliases: ['phone', 'phone number', 'mobile', 'mobile number', 'contact no', 'contact number', 'student mobile', 'student phone'] },
  { key: 'alternate_mobile', label: 'Alternate phone', type: 'phone',
    aliases: ['alternate phone', 'alternate phone number', 'alternate mobile', 'alternate mobile number', 'alt phone', 'alt mobile', 'secondary phone', 'alternate contact'] },
  { key: 'department', label: 'Department', required: true, type: 'department',
    aliases: ['department', 'dept', 'branch', 'department name', 'dept name'] },
  { key: 'course', label: 'Course', type: 'text', max: 80, aliases: ['course', 'programme', 'program', 'degree', 'course name'] },
  { key: 'academic_year', label: 'Academic year', required: true, type: 'academicYear',
    aliases: ['year', 'academic year', 'current year', 'year of study', 'study year'] },
  { key: 'section', label: 'Section', type: 'section', aliases: ['section', 'sec', 'class section'] },
  { key: 'batch', label: 'Batch', type: 'text', max: 40, aliases: ['batch', 'academic batch', 'batch year'] },
  { key: 'hostel', label: 'Hostel', type: 'location', aliases: ['hostel', 'hostel name', 'hostel code'] },
  { key: 'block', label: 'Block', type: 'location', aliases: ['block', 'block name', 'block number', 'block code'] },
  { key: 'floor', label: 'Floor', type: 'floor', aliases: ['floor', 'floor number', 'floor no'] },
  { key: 'room_number', label: 'Room number', type: 'room', aliases: ['room', 'room no', 'room number', 'room id'] },
  { key: 'bed_number', label: 'Bed number', type: 'text', max: 10, aliases: ['bed', 'bed no', 'bed number'] },
  { key: 'admission_date', label: 'Admission date', type: 'date', aliases: ['admission date', 'date of admission', 'joining date', 'date of joining'] },
  { key: 'expected_graduation', label: 'Expected graduation', type: 'graduation',
    aliases: ['graduation year', 'expected graduation', 'expected graduation date', 'passing year', 'year of passing', 'graduation date'] },
  // Outpass approvers: an employee ID, email or exact name. The mentor is assigned to the student; school, HOD, dean
  // and warden come from the faculty assignments, so those columns are only checked against them.
  { key: 'school', label: 'School', type: 'location', aliases: ['school', 'school name', 'school code'] },
  { key: 'mentor', label: 'Mentor', type: 'location', aliases: ['mentor', 'mentor name', 'mentor id', 'mentor email', 'mentor code', 'faculty mentor'] },
  { key: 'hod', label: 'HOD', type: 'location', aliases: ['hod', 'hod name', 'hod id', 'hod email', 'head of department', 'head of the department'] },
  { key: 'dean', label: 'Dean', type: 'location', aliases: ['dean', 'dean name', 'dean id', 'dean email'] },
  { key: 'warden', label: 'Hostel warden', type: 'location', aliases: ['warden', 'warden name', 'warden id', 'warden email', 'hostel warden'] },
]);

/** Headers that mean "roll number". They map to register_number only when the university treats both as one identifier. */
export const ROLL_NUMBER_ALIASES = Object.freeze(['roll number', 'roll no', 'rollno', 'student roll no', 'student roll number', 'roll']);

export const FIELD_BY_KEY = Object.freeze(Object.fromEntries(FIELDS.map((f) => [f.key, f])));
export const REQUIRED_FIELDS = FIELDS.filter((f) => f.required).map((f) => f.key);
/** Fields an import may only change on an existing student with explicit approval. */
export const SENSITIVE_FIELDS = Object.freeze(['full_name', 'email', 'room', 'mentor']);
/** Columns in the downloadable template, in order. */
export const TEMPLATE_COLUMNS = Object.freeze([
  ['full_name', 'Student Name'], ['register_number', 'Roll Number'], ['email', 'Email'], ['mobile', 'Phone Number'],
  ['department', 'Department'], ['academic_year', 'Academic Year'], ['hostel', 'Hostel Name'], ['block', 'Block'],
  ['room_number', 'Room Number'], ['floor', 'Floor'], ['bed_number', 'Bed Number'], ['alternate_mobile', 'Alternate Phone'],
  ['course', 'Course'], ['batch', 'Batch'], ['admission_date', 'Admission Date'], ['expected_graduation', 'Expected Graduation'],
  ['section', 'Section'], ['school', 'School'], ['mentor', 'Mentor'], ['hod', 'HOD'], ['dean', 'Dean'], ['warden', 'Hostel Warden'],
]);
