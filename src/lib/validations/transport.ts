import { z } from "zod";
import { indianPhoneSchema } from "./common";

// Forms post plain strings, so numbers and dates are validated as text and converted in the action.
const optionalText = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters`).optional();
const optionalDate = z
  .string()
  .trim()
  .optional()
  .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Enter a valid date");
const optionalTime = z
  .string()
  .trim()
  .optional()
  .refine((v) => !v || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), "Enter a time as HH:MM");
const optionalCoordinate = (label: string, limit: number) =>
  z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || (Number.isFinite(Number(v)) && Math.abs(Number(v)) <= limit), `${label} must be between -${limit} and ${limit}`);

export const vehicleSchema = z.object({
  registrationNumber: z.string().trim().min(3, "Enter the registration number").max(20, "Registration number is too long"),
  type: z.enum(["BUS", "MINI_BUS", "VAN", "OTHER"]),
  makeModel: optionalText(60),
  capacity: z.coerce.number({ message: "Enter the seating capacity" }).int("Capacity must be a whole number").min(1, "Capacity must be at least 1").max(200, "Capacity is too large"),
  status: z.enum(["ACTIVE", "MAINTENANCE", "RETIRED"]),
  insuranceExpiry: optionalDate,
  fitnessExpiry: optionalDate,
  gpsDeviceId: optionalText(60),
  notes: optionalText(300),
});

export const driverSchema = z.object({
  name: z.string().trim().min(2, "Enter the driver's name").max(80),
  phone: indianPhoneSchema,
  licenseNumber: z.string().trim().min(4, "Enter the licence number").max(30),
  licenseExpiry: optionalDate,
  staffId: z.string().trim().optional(),
  isActive: z.enum(["true", "false"]),
});

export const routeSchema = z.object({
  name: z.string().trim().min(2, "Enter a route name").max(60),
  description: optionalText(200),
  attendantName: optionalText(80),
  vehicleId: z.string().trim().optional(),
  driverId: z.string().trim().optional(),
  isActive: z.enum(["true", "false"]),
});

export const stopSchema = z.object({
  name: z.string().trim().min(2, "Enter a stop name").max(80),
  sequence: z.coerce.number({ message: "Enter the stop order" }).int("Order must be a whole number").min(1, "Order starts at 1").max(200),
  pickupTime: optionalTime,
  dropTime: optionalTime,
  address: optionalText(200),
  latitude: optionalCoordinate("Latitude", 90),
  longitude: optionalCoordinate("Longitude", 180),
});

export const assignStudentSchema = z.object({
  admissionNumber: z.string().trim().min(1, "Enter the student's admission number"),
  stopId: z.string().trim().min(1, "Choose a stop"),
});

export const gpsPingSchema = z.object({
  deviceId: z.string().trim().min(1).max(60),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speedKph: z.number().min(0).max(300).optional(),
  heading: z.number().min(0).max(360).optional(),
  recordedAt: z.string().datetime({ offset: true }).optional(),
});

export const gpsPayloadSchema = z.union([gpsPingSchema, z.object({ pings: z.array(gpsPingSchema).min(1).max(100) })]);

export type FormValues = Record<string, string>;
