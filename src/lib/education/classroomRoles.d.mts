export function canLaunchClassroom(access: unknown,mode: string): boolean;
export function classroomRole(context: unknown,classroomId: string): 'STUDENT'|'FACULTY'|null;
export function ownsClassroom(room: unknown,userId: string|null|undefined,classroomId: string): boolean;
export function studentClasses<T>(rows: T[]|null|undefined): T[];
