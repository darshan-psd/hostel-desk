// Reference data every installation needs.

/**
 * Initial complaint categories and their predefined problems.
 * An "Other Problem" entry (requires a typed description) is appended to every category.
 */
export const CATEGORIES = [
  {
    name: 'Electrical',
    icon: 'zap',
    description: 'Fans, lights, switches, sockets and wiring',
    problems: ['Fan not working', 'Light not working', 'Switch damaged', 'Socket not working', 'Electrical sparks'],
  },
  {
    name: 'Plumbing',
    icon: 'droplets',
    description: 'Taps, leaks, blockages, drainage and water supply',
    problems: ['Water leakage', 'Tap not working', 'Bathroom blockage', 'Water supply problem', 'Drainage issue'],
  },
  {
    name: 'Wi-Fi / Internet',
    icon: 'wifi',
    description: 'Connectivity and internet speed',
    problems: ['Wi-Fi not connecting', 'Slow internet', 'No internet connection'],
  },
  {
    name: 'Furniture',
    icon: 'armchair',
    description: 'Beds, chairs, tables and cupboards',
    problems: ['Bed damaged', 'Chair broken', 'Table damaged', 'Cupboard problem'],
  },
  {
    name: 'Cleaning',
    icon: 'sparkles',
    description: 'Room and bathroom cleaning, garbage collection',
    problems: ['Room not cleaned', 'Bathroom cleaning required', 'Garbage not collected'],
  },
  {
    name: 'Other',
    icon: 'circle-help',
    description: 'Anything that does not fit the categories above',
    problems: [],
  },
];

export const OTHER_PROBLEM_TITLE = 'Other Problem';

/** The three administrator accounts that share the Admin Portal. */
export const ADMINS = [
  { code: 'ADM-01', fullName: 'Chief Warden', email: 'admin1@example.com', designation: 'Chief Warden' },
  { code: 'ADM-02', fullName: 'Deputy Warden', email: 'admin2@example.com', designation: 'Deputy Warden' },
  { code: 'ADM-03', fullName: 'Hostel Office Admin', email: 'admin3@example.com', designation: 'Hostel Office' },
];

export const SETTINGS = [
  {
    key: 'complaints.sla_hours',
    value: { emergency: 4, high: 24, medium: 72, low: 168 },
    description: 'Target resolution time (hours) per priority. Open complaints past this are overdue.',
  },
  {
    key: 'complaints.max_images',
    value: 5,
    description: 'Maximum number of photos a student can attach to one complaint.',
  },
];
