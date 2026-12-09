// Sample data for development and demos. All people and contact details are fictitious.

export const HOSTELS = [
  {
    name: 'Aravali Boys Hostel',
    code: 'ABH',
    type: 'boys',
    wardenName: 'K. Raghavan',
    wardenPhone: '9876500001',
    address: 'North Campus',
    blocks: [
      { name: 'Block A', code: 'A', floors: 3, roomsPerFloor: 4, capacity: 2 },
      { name: 'Block B', code: 'B', floors: 3, roomsPerFloor: 4, capacity: 3 },
    ],
  },
  {
    name: 'Nilgiri Girls Hostel',
    code: 'NGH',
    type: 'girls',
    wardenName: 'S. Lakshmi',
    wardenPhone: '9876500002',
    address: 'South Campus',
    blocks: [{ name: 'Block A', code: 'A', floors: 3, roomsPerFloor: 4, capacity: 2 }],
  },
];

export const FLOOR_LABELS = ['Ground Floor', 'First Floor', 'Second Floor', 'Third Floor', 'Fourth Floor'];

export const STAFF = [
  { code: 'STF-E01', fullName: 'Ravi Kumar', email: 'ravi.kumar@example.com', mobile: '9876501001', category: 'Electrical', departmentCode: 'ELEC', specialization: 'Electrician', department: 'Electrical Maintenance', hostel: 'ABH' },
  { code: 'STF-P01', fullName: 'Suresh Babu', email: 'suresh.babu@example.com', mobile: '9876501002', category: 'Plumbing', departmentCode: 'PLMB', specialization: 'Plumber', department: 'Plumbing & Water Supply', hostel: 'ABH' },
  { code: 'STF-N01', fullName: 'Arjun Mehta', email: 'arjun.mehta@example.com', mobile: '9876501003', category: 'Wi-Fi / Internet', departmentCode: 'IT', specialization: 'Network Technician', department: 'IT Services' },
  { code: 'STF-F01', fullName: 'Joseph Thomas', email: 'joseph.thomas@example.com', mobile: '9876501004', category: 'Furniture', departmentCode: 'CIVIL', specialization: 'Carpenter', department: 'Carpentry' },
  { code: 'STF-C01', fullName: 'Meena Kumari', email: 'meena.kumari@example.com', mobile: '9876501005', category: 'Cleaning', departmentCode: 'HSKP', specialization: 'Housekeeping', department: 'Housekeeping', hostel: 'NGH', block: 'A' },
  { code: 'STF-K01', fullName: 'Lakshmanan Pillai', email: 'lakshmanan.pillai@example.com', mobile: '9876501006', category: 'Food', departmentCode: 'FOOD', specialization: 'Mess Supervisor', department: 'Food Services' },
  { code: 'STF-L01', fullName: 'Govind Rao', email: 'govind.rao@example.com', mobile: '9876501007', category: 'Laundry', departmentCode: 'LNDRY', specialization: 'Laundry', department: 'Laundry Services' },
  { code: 'STF-S01', fullName: 'Prakash Yadav', email: 'prakash.yadav@example.com', mobile: '9876501008', category: 'Safety & Security', departmentCode: 'SEC', specialization: 'Security', department: 'Security' },
];

/**
 * Management accounts for the six-role model. Wardens are scoped to hostels;
 * the estate manager has no department scope (sees every department);
 * supervisors cover departments and become each department's default.
 */
export const MANAGEMENT = [
  { code: 'WRD-ABH', role: 'warden', fullName: 'K. Raghavan', email: 'warden.abh@example.com', mobile: '9876500001', designation: 'Warden, Aravali Boys Hostel', hostels: ['ABH'] },
  { code: 'WRD-NGH', role: 'warden', fullName: 'S. Lakshmi', email: 'warden.ngh@example.com', mobile: '9876500002', designation: 'Warden, Nilgiri Girls Hostel', hostels: ['NGH'] },
  { code: 'EST-01', role: 'estate_manager', fullName: 'R. Venkatesh', email: 'estate.manager@example.com', mobile: '9876500003', designation: 'Estate Manager' },
  { code: 'SUP-MNT', role: 'supervisor', fullName: 'P. Senthil', email: 'supervisor.maintenance@example.com', mobile: '9876500004', designation: 'Maintenance Supervisor', departments: ['ELEC', 'PLMB', 'CIVIL', 'HSKP', 'IT'], defaultFor: ['ELEC', 'PLMB', 'CIVIL', 'HSKP', 'IT'] },
  { code: 'SUP-FOOD', role: 'supervisor', fullName: 'A. Nirmala', email: 'supervisor.food@example.com', mobile: '9876500005', designation: 'Mess Supervisor', departments: ['FOOD'], defaultFor: ['FOOD'] },
  { code: 'SUP-SVC', role: 'supervisor', fullName: 'M. Joseph', email: 'supervisor.services@example.com', mobile: '9876500006', designation: 'Services Supervisor', departments: ['LNDRY', 'SEC', 'GEN'], defaultFor: ['LNDRY', 'SEC', 'GEN'] },
];

/**
 * Outpass approvers (DSU GatePass) and what they cover. `classes` are
 * [department, academic year] pairs; a dean's `school` is created with every demo department.
 */
export const ACADEMIC_STAFF = [
  { code: 'MEN-CSE', role: 'mentor', fullName: 'Dr. N. Kavitha', email: 'mentor.cse@example.com', mobile: '9876503001', designation: 'Assistant Professor, CSE', classes: [['Computer Science and Engineering', 3]] },
  { code: 'MEN-IT', role: 'mentor', fullName: 'T. Arul', email: 'mentor.it@example.com', mobile: '9876503002', designation: 'Assistant Professor, IT', classes: [['Information Technology', 4]] },
  { code: 'HOD-CSE', role: 'hod', fullName: 'Dr. B. Ramesh', email: 'hod.cse@example.com', mobile: '9876503003', designation: 'Head of CSE', departments: ['Computer Science and Engineering'] },
  { code: 'HOD-IT', role: 'hod', fullName: 'Dr. G. Malathi', email: 'hod.it@example.com', mobile: '9876503004', designation: 'Head of IT', departments: ['Information Technology'] },
  { code: 'AD-SET', role: 'ad', fullName: 'Dr. K. Meenakshi', email: 'ad.set@example.com', mobile: '9876503006', designation: 'Associate Dean, Engineering and Technology', school: { name: 'School of Engineering and Technology', code: 'SET' } },
  { code: 'DEAN-SET', role: 'dean', fullName: 'Dr. V. Subramanian', email: 'dean.set@example.com', mobile: '9876503005', designation: 'Dean, Engineering and Technology', school: { name: 'School of Engineering and Technology', code: 'SET' } },
];

/** The college roster used for identity verification during QR registration. */
export const STUDENT_REGISTRY = [
  { registerNumber: '22CSE1001', fullName: 'Priya Sharma', department: 'Computer Science and Engineering', academicYear: 3, email: 'priya.sharma@example.com', mobile: '9876502001', dateOfBirth: '2004-03-14' },
  { registerNumber: '22ECE1002', fullName: 'Rahul Nair', department: 'Electronics and Communication Engineering', academicYear: 3, email: 'rahul.nair@example.com', mobile: '9876502002', dateOfBirth: '2004-07-22' },
  { registerNumber: '23MEC1003', fullName: 'Karthik Reddy', department: 'Mechanical Engineering', academicYear: 2, email: 'karthik.reddy@example.com', mobile: '9876502003', dateOfBirth: '2005-01-09' },
  { registerNumber: '23CSE1004', fullName: 'Ananya Iyer', department: 'Computer Science and Engineering', academicYear: 2, email: 'ananya.iyer@example.com', mobile: '9876502004', dateOfBirth: '2005-05-30' },
  { registerNumber: '24EEE1005', fullName: 'Mohammed Faisal', department: 'Electrical and Electronics Engineering', academicYear: 1, email: 'mohammed.faisal@example.com', mobile: '9876502005', dateOfBirth: '2006-02-17' },
  { registerNumber: '24CIV1006', fullName: 'Sneha Patel', department: 'Civil Engineering', academicYear: 1, email: 'sneha.patel@example.com', mobile: '9876502006', dateOfBirth: '2006-09-03' },
  { registerNumber: '21ITE1007', fullName: 'Vikram Singh', department: 'Information Technology', academicYear: 4, email: 'vikram.singh@example.com', mobile: '9876502007', dateOfBirth: '2003-11-25' },
  { registerNumber: '22BIO1008', fullName: 'Divya Menon', department: 'Biotechnology', academicYear: 3, email: 'divya.menon@example.com', mobile: '9876502008', dateOfBirth: '2004-12-12' },
];

/** A registered student so the Student Portal can be explored before QR registration exists. */
export const DEMO_STUDENT = {
  registerNumber: '22CSE1001',
  hostel: 'NGH',
  block: 'A',
  room: '101',
  course: 'B.E. Computer Science and Engineering',
  admissionYear: 2023,
  expectedGraduationDate: '2027-05-31',
};

/** A second registered student, close to graduation, for the lifecycle screens. */
export const DEMO_STUDENT_GRADUATING = {
  registerNumber: '21ITE1007',
  hostel: 'ABH',
  block: 'A',
  room: '101',
  course: 'B.Tech Information Technology',
  admissionYear: 2022,
  expectedGraduationDate: '2026-12-31',
};
