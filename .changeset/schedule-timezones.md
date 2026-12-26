---
'@ontrails/core': minor
---

The schedule runtime now runs a schedule in its `timezone`. `schedule('schedule.report', { cron: '0 9 * * *', timezone: 'America/New_York' })` used to run at 09:00 in the system's timezone and log a warning. It now runs at 09:00 in New York, including across daylight saving changes. A schedule without a timezone still uses the system's timezone. A timezone must be an IANA name; a UTC offset such as `+05:30` is now a `ValidationError`.

A custom `cron` factory for `createScheduleRuntime()` receives `{ timezone }` as its third argument. A factory with only two parameters still works, and `start()` warns about each schedule whose timezone it cannot apply.
