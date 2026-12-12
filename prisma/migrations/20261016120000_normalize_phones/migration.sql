-- Store every valid Indian mobile number as +91XXXXXXXXXX (the app now saves them this way).

-- Numbers that aren't valid Indian mobiles are left untouched.

UPDATE "School" SET "phone" = '+91' || right(regexp_replace("phone", '\D', '', 'g'), 10)
WHERE "phone" ~ '^(\+91[\s-]?|0)?[6-9][0-9]{9}$' AND "phone" <> '+91' || right(regexp_replace("phone", '\D', '', 'g'), 10);

UPDATE "User" SET "phone" = '+91' || right(regexp_replace("phone", '\D', '', 'g'), 10)
WHERE "phone" ~ '^(\+91[\s-]?|0)?[6-9][0-9]{9}$' AND "phone" <> '+91' || right(regexp_replace("phone", '\D', '', 'g'), 10);

UPDATE "Staff" SET "phone" = '+91' || right(regexp_replace("phone", '\D', '', 'g'), 10)
WHERE "phone" ~ '^(\+91[\s-]?|0)?[6-9][0-9]{9}$' AND "phone" <> '+91' || right(regexp_replace("phone", '\D', '', 'g'), 10);

UPDATE "Student" SET "phone" = '+91' || right(regexp_replace("phone", '\D', '', 'g'), 10)
WHERE "phone" ~ '^(\+91[\s-]?|0)?[6-9][0-9]{9}$' AND "phone" <> '+91' || right(regexp_replace("phone", '\D', '', 'g'), 10);

UPDATE "Student" SET "emergencyContactPhone" = '+91' || right(regexp_replace("emergencyContactPhone", '\D', '', 'g'), 10)
WHERE "emergencyContactPhone" ~ '^(\+91[\s-]?|0)?[6-9][0-9]{9}$' AND "emergencyContactPhone" <> '+91' || right(regexp_replace("emergencyContactPhone", '\D', '', 'g'), 10);

UPDATE "Guardian" SET "phone" = '+91' || right(regexp_replace("phone", '\D', '', 'g'), 10)
WHERE "phone" ~ '^(\+91[\s-]?|0)?[6-9][0-9]{9}$' AND "phone" <> '+91' || right(regexp_replace("phone", '\D', '', 'g'), 10);

UPDATE "Driver" SET "phone" = '+91' || right(regexp_replace("phone", '\D', '', 'g'), 10)
WHERE "phone" ~ '^(\+91[\s-]?|0)?[6-9][0-9]{9}$' AND "phone" <> '+91' || right(regexp_replace("phone", '\D', '', 'g'), 10);

UPDATE "AdmissionEnquiry" SET "guardianPhone" = '+91' || right(regexp_replace("guardianPhone", '\D', '', 'g'), 10)
WHERE "guardianPhone" ~ '^(\+91[\s-]?|0)?[6-9][0-9]{9}$' AND "guardianPhone" <> '+91' || right(regexp_replace("guardianPhone", '\D', '', 'g'), 10);
