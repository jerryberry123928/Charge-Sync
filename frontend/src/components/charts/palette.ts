// Validated with the dataviz palette validator (light surface): all checks pass.
export const SERIES = ['#4C7CF0', '#1BA39C', '#C9772A', '#9B5DE5'];

// Reserved for state; always shipped with an icon or text label, never colour alone.
export const STATUS_COLOR: Record<string, string> = {
  Available: '#2f9e6e',
  Occupied: '#4c7cf0',
  Reserved: '#c98a12',
  Maintenance: '#b0812a',
  Faulty: '#d8434b',
};
