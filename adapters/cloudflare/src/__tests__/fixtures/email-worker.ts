import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { cloudflareEmail } from '../../email/index.js';
import { createWorkersHandler } from '../../workers/index.js';

const mail = cloudflareEmail('mail', { binding: 'EMAIL' });

const confirm = trail('trip.confirm', {
  implementation: async ({ from, to }, ctx) => {
    const sent = await mail.from(ctx).send({
      attachments: [
        {
          content: btoa('BEGIN:VCALENDAR'),
          disposition: 'attachment',
          filename: 'trip.ics',
          type: 'text/calendar',
        },
      ],
      from: { email: from, name: 'Trips' },
      subject: 'Trip booked',
      text: 'See you at the trailhead.',
      to,
    });
    return sent.isErr() ? sent : Result.ok(sent.value);
  },
  input: z.object({ from: z.string(), to: z.array(z.string()) }),
  intent: 'write',
  output: z.object({ messageId: z.string() }),
  permit: 'public',
  resources: [mail],
});

export default createWorkersHandler(topo('email-worker', { confirm, mail }));
