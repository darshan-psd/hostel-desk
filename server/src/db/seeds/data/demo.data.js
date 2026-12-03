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
  { code: 'STF-E01', fullName: 'Ravi Kumar', email: 'ravi.kumar@example.com', mobile: '9876501001', category: 'Electrical', department: 'Electrical Maintenance', hostel: 'ABH' },
  { code: 'STF-P01', fullName: 'Suresh Babu', email: 'suresh.babu@example.com', mobile: '9876501002', category: 'Plumbing', department: 'Plumbing & Water Supply', hostel: 'ABH' },
  { code: 'STF-N01', fullName: 'Arjun Mehta', email: 'arjun.mehta@example.com', mobile: '9876501003', category: 'Wi-Fi / Internet', department: 'IT Services' },
  { code: 'STF-F01', fullName: 'Joseph Thomas', email: 'joseph.thomas@example.com', mobile: '9876501004', category: 'Furniture', department: 'Carpentry' },
  { code: 'STF-C01', fullName: 'Meena Kumari', email: 'meena.kumari@example.com', mobile: '9876501005', category: 'Cleaning', department: 'Housekeeping', hostel: 'NGH', block: 'A' },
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
export const DEMO_STUDENT = { registerNumber: '22CSE1001', hostel: 'NGH', block: 'A', room: '101' };
