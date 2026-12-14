function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function formatApiErrorPayload(payload: unknown, status: number): string {
  if (isRecord(payload)) {
    const errors = payload.errors;
    if (isRecord(errors)) {
      const validationMessages = Object.entries(errors).flatMap(([field, value]) => {
        const messages = Array.isArray(value) ? value : [value];
        return messages
          .filter((message): message is string => typeof message === 'string' && message.trim() !== '')
          .map((message) => `${field}: ${message}`);
      });
      if (validationMessages.length > 0) return validationMessages.join(' ');
    }

    for (const key of ['detail', 'title', 'error'] as const) {
      const message = payload[key];
      if (typeof message === 'string' && message.trim() !== '') return message;
    }
  }

  return `Request failed with status ${status}`;
}
