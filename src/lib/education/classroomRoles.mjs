// UI routing only. Supabase remains the authority for enrollment, ownership and release.
export function canLaunchClassroom(access, mode) {
  if (access?.can_open !== true) return false;
  if (mode === 'STUDENT') return access.is_student === true;
  return mode === 'FACULTY' && access.is_faculty === true;
}

export function classroomRole(context, classroomId) {
  if (!classroomId || context?.id !== classroomId) return null;
  return context.role === 'STUDENT' || context.role === 'FACULTY' ? context.role : null;
}

export function ownsClassroom(room, userId, classroomId) {
  return !!userId && !!classroomId && room?.id === classroomId &&
    room.faculty_user_id === userId && room.status === 'ACTIVE';
}

export function studentClasses(rows) {
  return Array.isArray(rows) ? rows.filter(row => row?.role_key === 'STUDENT' &&
    !!row.classroom_id && !['ARCHIVED','RETIRED','REVOKED','INACTIVE','SUSPENDED','DROPPED'].includes(row.status)) : [];
}
