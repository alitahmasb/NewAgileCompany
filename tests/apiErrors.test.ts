import assert from 'node:assert/strict';
import test from 'node:test';
import { formatApiErrorPayload } from '../src/lib/apiErrors.ts';

test('formats ASP.NET validation problem details with field names', () => {
  const message = formatApiErrorPayload(
    {
      title: 'One or more validation errors occurred.',
      errors: {
        Title: ['The Title field is required.'],
        Priority: ['Priority must be Critical, High, Medium, or Low.'],
      },
    },
    400
  );

  assert.equal(
    message,
    'Title: The Title field is required. Priority: Priority must be Critical, High, Medium, or Low.'
  );
});

test('uses problem details title when there are no field errors', () => {
  assert.equal(
    formatApiErrorPayload({ title: 'The assignee must be an enabled member of this project.' }, 400),
    'The assignee must be an enabled member of this project.'
  );
});

test('falls back to the HTTP status when the error payload is unusable', () => {
  assert.equal(formatApiErrorPayload(null, 503), 'Request failed with status 503');
});
