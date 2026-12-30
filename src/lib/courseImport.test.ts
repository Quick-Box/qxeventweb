import { describe, expect, it } from "vitest";
import { courseImportWarnings } from "./courseImport";

describe("courseImportWarnings", () => {
  const result = { course_count: 2, unknown_classes: [], classes_without_course: [], missing_run_courses: [], forked_classes: [], random_order_courses: [], ignored_person_assignments: 0 };

  it("is empty when everything is assigned", () => {
    expect(courseImportWarnings(result)).toEqual([]);
  });

  it("lists the names of each problem", () => {
    expect(courseImportWarnings({ ...result, unknown_classes: ["H10", "D10"], classes_without_course: ["H21"] })).toEqual([
      "Classes without a course: H21.",
      "Unknown classes in the file: H10, D10.",
    ]);
    expect(courseImportWarnings({ ...result, forked_classes: ["H21"], ignored_person_assignments: 3 })).toEqual([
      "Classes with forked courses, none is assigned: H21.",
      "Courses of 3 single runners in the file were not assigned.",
    ]);
  });
});
