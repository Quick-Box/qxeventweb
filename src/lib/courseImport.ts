import { array, number, object, string, type InferOutput } from "valibot";

/** Result of qxeventd's `importCoursesOcadIofXml3` and `importCoursesOcadTxt`. */
export const ImportCoursesResultSchema = object({
  course_count: number(),
  /** Classes in the file which are not in the stage. */
  unknown_classes: array(string()),
  /** Classes of the stage which have no course now. */
  classes_without_course: array(string()),
  /** Classes with forked courses, a class can have only one course, so these have none. */
  forked_classes: array(string()),
  /** Courses with controls in any order, which are checked in the order they have in the file. */
  random_order_courses: array(string()),
  /** Number of the course assignments to single persons, which are not imported. */
  ignored_person_assignments: number(),
  /** Courses assigned to single runs which are not in the file, the runs have the class course now. */
  missing_run_courses: array(string()),
});

export type ImportCoursesResult = InferOutput<typeof ImportCoursesResultSchema>;

/** What the organizer has to check after the import, a sentence for each problem. */
export function courseImportWarnings(result: ImportCoursesResult): string[] {
  const warning = (text: string, names: string[]) => names.length > 0 ? [`${text}: ${names.join(", ")}.`] : [];
  return [
    ...warning("Classes without a course", result.classes_without_course),
    ...warning("Classes with forked courses, none is assigned", result.forked_classes),
    ...warning("Unknown classes in the file", result.unknown_classes),
    ...warning("Runners' own courses missing in the file", result.missing_run_courses),
    ...warning("Courses with controls in any order, the order in the file will be required", result.random_order_courses),
    ...(result.ignored_person_assignments > 0 ? [`Courses of ${result.ignored_person_assignments} single runners in the file were not assigned.`] : []),
  ];
}
