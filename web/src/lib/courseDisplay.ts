import type { PublicCourse } from '../../../src/shared/course';

/**
 * Older defaults appended " course" to the opening name (or used "Opening
 * course" for free-form studies). Show the clean title without rewriting the
 * stored value, so agent references to the original title still work.
 */
export function displayCourseTitle(course: Readonly<PublicCourse>): string {
  if (course.opening && course.title === `${course.opening.name} course`) {
    return course.opening.name;
  }
  if (course.title === 'Opening course') return 'Untitled';
  return course.title;
}
