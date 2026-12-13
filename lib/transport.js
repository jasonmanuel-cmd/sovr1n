// ============================================================
// lib/transport.js — vehicle classes and equipment types.
//
// PLACEHOLDER LISTS: Frank is sending the final equipment
// classifications and sign-up requirements (Dec 12 meeting). Until
// then these mirror the four classes on the Transportation screen.
// Per the meeting, only Economy and Pickup are open at launch.
// Keep public/app/marketplace.js (Marketplace.classes / equipmentTypes)
// in step with this file.
// ============================================================

// Keys match loads.cargo_tier.
const VEHICLE_CLASSES = {
  small: { label: 'Class A Economy', open: true },
  medium: { label: 'Class B Pickup', open: true },
  large: { label: 'Class C Hotshot', open: false },
  heavy: { label: 'Class D Commercial', open: false },
};

const EQUIPMENT_TYPES = {
  'car-suv': 'Car / SUV',
  'pickup-bed': 'Pickup bed',
  'utility-trailer': 'Utility trailer',
  'enclosed-trailer': 'Enclosed trailer',
  'flatbed': 'Flatbed',
  'car-hauler': 'Car hauler',
  'box-truck': 'Box truck',
  'reefer': 'Reefer (refrigerated)',
  'dry-van': 'Dry van',
  'other': 'Other',
};

module.exports = { VEHICLE_CLASSES, EQUIPMENT_TYPES };
