// Reference data every installation needs.

/**
 * Initial complaint categories and their predefined problems.
 * An "Other Problem" entry (requires a typed description) is appended to every category.
 */
export const CATEGORIES = [
  {
    name: 'Electrical',
    icon: 'zap',
    department: 'ELEC',
    description: 'Fans, lights, switches, sockets and wiring',
    problems: ['Fan not working', 'Light not working', 'Switch damaged', 'Socket not working', 'Electrical sparks'],
  },
  {
    name: 'Plumbing',
    icon: 'droplets',
    department: 'PLMB',
    description: 'Taps, leaks, blockages, drainage and water supply',
    problems: ['Water leakage', 'Tap not working', 'Bathroom blockage', 'Water supply problem', 'Drainage issue'],
  },
  {
    name: 'Wi-Fi / Internet',
    icon: 'wifi',
    department: 'IT',
    description: 'Connectivity and internet speed',
    problems: ['Wi-Fi not connecting', 'Slow internet', 'No internet connection'],
  },
  {
    name: 'Furniture',
    icon: 'armchair',
    department: 'CIVIL',
    description: 'Beds, chairs, tables and cupboards',
    problems: ['Bed damaged', 'Chair broken', 'Table damaged', 'Cupboard problem'],
  },
  {
    name: 'Cleaning',
    icon: 'sparkles',
    department: 'HSKP',
    description: 'Room and bathroom cleaning, garbage collection',
    problems: ['Room not cleaned', 'Bathroom cleaning required', 'Garbage not collected'],
  },
  {
    name: 'Civil Maintenance',
    icon: 'building-2',
    department: 'CIVIL',
    description: 'Doors, windows, walls, ceilings, flooring and painting',
    problems: ['Door or lock damaged', 'Window or glass broken', 'Wall or ceiling crack', 'Seepage or dampness', 'Floor tiles damaged'],
  },
  {
    name: 'Food',
    icon: 'utensils',
    department: 'FOOD',
    requiresStateClassification: true,
    description: 'Mess food quality, hygiene, quantity, timing and menu (choose your state food preference)',
    problems: [
      'Food quality issue',
      'Food hygiene / cleanliness',
      'Insufficient quantity',
      'Menu not followed',
      'Meal timing issue',
      'Drinking water issue',
      'Foreign object in food',
    ],
  },
  {
    name: 'Laundry',
    icon: 'shirt',
    department: 'LNDRY',
    description: 'Laundry collection, washing, ironing and returns',
    problems: ['Clothes not returned', 'Clothes damaged', 'Clothes missing', 'Delayed laundry service', 'Poor washing quality', 'Ironing issue'],
  },
  {
    name: 'Safety & Security',
    icon: 'shield-alert',
    department: 'SEC',
    description: 'Security guards, CCTV, gates, fire safety and emergencies',
    problems: ['Security concern', 'Gate or lock issue', 'CCTV not working', 'Fire safety equipment issue', 'Unauthorised person in hostel'],
  },
  {
    name: 'Other',
    icon: 'circle-help',
    department: 'GEN',
    description: 'Anything that does not fit the categories above',
    problems: [],
  },
];

/**
 * Departments that complaints are routed to. `isMaintenance` departments are
 * the Estate Manager's maintenance focus; Food, Laundry, Security and General
 * are service departments.
 */
export const DEPARTMENTS = [
  { code: 'ELEC', name: 'Electrical', kind: 'maintenance', isMaintenance: true, description: 'Electrical maintenance' },
  { code: 'PLMB', name: 'Plumbing & Water Supply', kind: 'maintenance', isMaintenance: true, description: 'Plumbing, drainage and water supply' },
  { code: 'CIVIL', name: 'Civil & Carpentry', kind: 'maintenance', isMaintenance: true, description: 'Civil works, furniture and carpentry' },
  { code: 'HSKP', name: 'Housekeeping', kind: 'housekeeping', isMaintenance: true, description: 'Cleaning and waste management' },
  { code: 'IT', name: 'IT & Network', kind: 'it', isMaintenance: true, description: 'Wi-Fi and network services' },
  { code: 'FOOD', name: 'Food Services (Mess)', kind: 'food', isMaintenance: false, description: 'Mess and dining services' },
  { code: 'LNDRY', name: 'Laundry Services', kind: 'laundry', isMaintenance: false, description: 'Laundry collection and returns' },
  { code: 'SEC', name: 'Security', kind: 'security', isMaintenance: false, description: 'Hostel security and safety' },
  { code: 'GEN', name: 'General Administration', kind: 'general', isMaintenance: false, description: 'Anything not handled by a specific department' },
];

/** Regional food classifications for Food complaints (admin can add more). */
export const STATE_CLASSIFICATIONS = [
  { code: 'TN', name: 'Tamil Nadu', description: 'Tamil Nadu food' },
  { code: 'AP', name: 'Andhra Pradesh', description: 'Andhra Pradesh food' },
  { code: 'KL', name: 'Kerala', description: 'Kerala food' },
];

export const OTHER_PROBLEM_TITLE = 'Other Problem';

/** The Admin (Hostel Coordinator) accounts. */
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
