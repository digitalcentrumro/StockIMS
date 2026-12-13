// Predefined equipment specifications based on model

export interface SpecOptions {
  cpu: string[]
  ram: string[]
  storage: string[]
  gpu?: string[]
}

// Laptop specifications
const LAPTOP_SPECS: Record<string, SpecOptions> = {
  'Lenovo E14': {
    cpu: ['Intel Core i5', 'Intel Core i7', 'Ultra 5', 'Ultra 7', 'Custom'],
    ram: ['8GB', '16GB', '32GB', 'Custom'],
    storage: ['256GB', '512GB', '1TB', 'Custom'],
  },
  'Lenovo E16': {
    cpu: ['Intel Core i5', 'Intel Core i7', 'Ultra 5', 'Ultra 7', 'Custom'],
    ram: ['8GB', '16GB', '32GB', 'Custom'],
    storage: ['256GB', '512GB', '1TB', 'Custom'],
  },
  'MacBook Pro 14"': {
    cpu: ['M3', 'M3 Pro', 'M3 Max', 'M4', 'M4 Pro', 'M4 Max', 'Custom'],
    ram: ['16GB', '32GB', '36GB', '48GB', '64GB', '96GB', '128GB', 'Custom'],
    storage: ['512GB', '1TB', '2TB', '4TB', '8TB', 'Custom'],
  },
  'MacBook Pro 16"': {
    cpu: ['M3 Pro', 'M3 Max', 'M4', 'M4 Pro', 'M4 Max', 'Custom'],
    ram: ['18GB', '36GB', '48GB', '64GB', '96GB', '128GB', 'Custom'],
    storage: ['512GB', '1TB', '2TB', '4TB', '8TB', 'Custom'],
  },
  'MacBook Air 13"': {
    cpu: ['M3', 'M4', 'Custom'],
    ram: ['8GB', '16GB', '24GB', 'Custom'],
    storage: ['256GB', '512GB', '1TB', '2TB', 'Custom'],
  },
  'MacBook Air 14"': {
    cpu: ['M3', 'M4', 'Custom'],
    ram: ['8GB', '16GB', '24GB', 'Custom'],
    storage: ['256GB', '512GB', '1TB', '2TB', 'Custom'],
  },
}

// iPhone storage options
const IPHONE_STORAGE = ['64GB', '128GB', '256GB', '512GB', '1TB', 'Custom']

// Workstation specifications
const WORKSTATION_SPECS: SpecOptions = {
  cpu: ['Intel Core i5', 'Intel Core i7', 'Intel Core i9', 'Ultra 5', 'Ultra 7', 'Ultra 9', 'Custom'],
  ram: ['16GB', '32GB', '64GB', '128GB', 'Custom'],
  storage: ['256GB', '512GB', '1TB', '2TB', '4TB', 'Custom'],
  gpu: [
    'Nvidia RTX 3060',
    'Nvidia RTX 3070',
    'Nvidia RTX 3080',
    'Nvidia RTX 3090',
    'Nvidia RTX 4090',
    'AMD RX 7600',
    'AMD RX 6700 XT',
    'AMD RX 7800 XT',
    'AMD RX 7900 XT',
    'AMD RX 7900 XTX',
    'Custom',
  ],
}

// Helper function to get specs for a laptop model
function getLaptopSpecs(modelName: string): SpecOptions | null {
  return LAPTOP_SPECS[modelName] || null
}

// Helper function to check if a value is "Custom"
export function isCustomValue(value: string): boolean {
  return value === 'Custom'
}
