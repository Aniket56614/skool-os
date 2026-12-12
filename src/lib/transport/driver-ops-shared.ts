export const VEHICLE_CHECKS = [
  { key: "tyres", label: "Tyres and wheel nuts" },
  { key: "brakes", label: "Brakes" },
  { key: "lights", label: "Headlights, indicators and brake lights" },
  { key: "doors", label: "Doors and emergency exit" },
  { key: "mirrors", label: "Mirrors and windscreen" },
  { key: "horn", label: "Horn and warning signals" },
  { key: "firstAid", label: "First aid kit" },
  { key: "fireExtinguisher", label: "Fire extinguisher" },
] as const;

export type VehicleCheckKey = (typeof VEHICLE_CHECKS)[number]["key"];
