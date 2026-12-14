import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';

export type DbUser = typeof users.$inferSelect;

/**
 * Synchronize authenticated user record.
 * SEC-001: Every newly provisioned user receives the least-privileged role (`ProjectMember`).
 * Role assignment/elevation is never performed automatically on signup or by self-service profile edits.
 */
export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string
): Promise<DbUser> {
  try {
    const safeName = displayName?.trim() || email.split('@')[0] || 'User';
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: safeName,
        role: 'ProjectMember',
        department: 'Enterprise IT',
        organization: 'Headquarters',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: safeName,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Failed to sync user record:', error);
    throw new Error('Unable to synchronize user profile.', { cause: error });
  }
}

/**
 * SEC-002: Self-service profile edits may update display preferences (displayName / department)
 * only; role changes are strictly prohibited on this path.
 */
export async function updateUserPreferences(
  uid: string,
  department: string,
  displayName?: string
): Promise<DbUser | null> {
  try {
    const patch: Partial<typeof users.$inferInsert> = {
      department: department.trim() || 'Enterprise IT',
    };
    if (displayName && displayName.trim()) {
      patch.displayName = displayName.trim();
    }
    const [updated] = await db
      .update(users)
      .set(patch)
      .where(eq(users.uid, uid))
      .returning();

    return updated ?? null;
  } catch (error) {
    console.error('Failed to update user preferences:', error);
    throw new Error('Unable to update user profile preferences.', { cause: error });
  }
}
