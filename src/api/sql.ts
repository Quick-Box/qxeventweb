/**
 * SQL queries of the event DB (QuickEvent's schema), the only place the web client
 * depends on its table and column names.
 */
import { RECENT_CARDS_LIMIT } from "~/lib/card";
import { FINISH_PUNCH_CODE, isFinishCode } from "~/lib/classDef";
import { UNREAL_TIME_MSEC } from "~/lib/punch";
import { RUN_FLAGS } from "~/lib/results";
import { CARD_FLAGS } from "~/lib/runs";

export function sqlQuotedString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Integer interpolated into SQL, guards against a non-integer sneaking in. */
function sqlInt(value: number): string {
  if (!Number.isInteger(value)) throw new Error(`Not an integer SQL value: ${value}`);
  return value.toString();
}

export const CONFIG_QUERY = "SELECT * FROM config";

/** Classes run in the stage with their start definitions, see `parseClassDefs`. */
export function classesQuery(stage: number): string {
  return `SELECT classes.id, classes.name,
      classdefs.startTimeMin, classdefs.startIntervalMin, classdefs.lastStartTimeMin, classdefs.mapCount
    FROM classes, classdefs
    WHERE classdefs.classid = classes.id AND classdefs.stageid = ${sqlInt(stage)}
    ORDER BY classes.name`;
}

/**
 * Classes of the stage with their start definition, course and the counts of the running and finished runners; see `parseClassOverviews`.
 * The runs are counted in a subquery, joining them per competitor would scan the stage runs for each competitor,
 * QuickEvent has no index on `runs.competitorId`.
 */
export function classOverviewsQuery(stage: number): string {
  const stageId = sqlInt(stage);
  return `SELECT classes.id, classes.name,
      classdefs.startTimeMin, classdefs.startIntervalMin, classdefs.lastStartTimeMin, classdefs.mapCount,
      classdefs.courseId, courses.name AS courseName, courses.length AS courseLength, courses.climb AS courseClimb,
      COALESCE(counts.runners, 0) AS runners, COALESCE(counts.finished, 0) AS finished
    FROM classes
    INNER JOIN classdefs ON classdefs.classid = classes.id AND classdefs.stageid = ${stageId}
    LEFT JOIN courses ON courses.id = classdefs.courseid
    LEFT JOIN (
      SELECT competitors.classid, COUNT(*) AS runners, SUM(CASE WHEN runs.timems > 0 THEN 1 ELSE 0 END) AS finished
        FROM runs
        INNER JOIN competitors ON runs.competitorid = competitors.id
        WHERE runs.stageid = ${stageId} AND runs.isRunning = true
        GROUP BY competitors.classid
    ) AS counts ON counts.classid = classes.id
    ORDER BY classes.name`;
}

/** Codes of the course in their order, including the start and finish ones; see `parseCourseCodes`. */
export function courseCodesQuery(courseId: number): string {
  return `SELECT codes.code
    FROM coursecodes
    INNER JOIN codes ON codes.id = coursecodes.codeId
    WHERE coursecodes.courseId = ${sqlInt(courseId)}
    ORDER BY coursecodes.position`;
}

/** Codes of the run's course in its stage in their order, including the start and finish ones; see `parseCourseCodes`. */
export function runCourseCodesQuery(runId: number): string {
  return `SELECT codes.code
    FROM runs
    INNER JOIN competitors ON competitors.id = runs.competitorId
    INNER JOIN classdefs ON classdefs.classId = competitors.classId AND classdefs.stageId = runs.stageId
    INNER JOIN coursecodes ON coursecodes.courseId = classdefs.courseId
    INNER JOIN codes ON codes.id = coursecodes.codeId
    WHERE runs.id = ${sqlInt(runId)}
    ORDER BY coursecodes.position`;
}

const RECENT_PUNCHES_LIMIT = 100;

/**
 * Last received punches of the stage, newest first, with the runner and class if any; see `parsePunchRows`.
 * A punch of an unknown SI card has no run.
 * The position is the current rank by the run time among all the runners of the class at the station (all the finish ones
 * taken as one), the same times share it. Only the runner's first punch there counts; runners with a result flag
 * (DIS, MP, NC, ...) and punches without a valid time are not ranked.
 * @param filter `code`: only punches of this station, a finish code selects the punches of all the finish ones;
 *   `classId`: only punches of the runners of this class.
 */
export function recentPunchesQuery(stage: number, { code, classId }: { code?: number; classId?: number } = {}): string {
  const codeFilter = code === undefined ? ""
    : isFinishCode(code) ? `AND punches.code >= ${FINISH_PUNCH_CODE}`
    : `AND punches.code = ${sqlInt(code)}`;
  const classFilter = classId === undefined ? ""
    : `AND punches.runId IN (
        SELECT runs.id FROM runs INNER JOIN competitors ON competitors.id = runs.competitorId
          WHERE runs.stageId = ${sqlInt(stage)} AND competitors.classId = ${sqlInt(classId)})`;
  const station = `CASE WHEN punches.code >= ${FINISH_PUNCH_CODE} THEN ${FINISH_PUNCH_CODE} ELSE punches.code END`;
  // The punches are limited before the ranking is joined, joining it to all the punches of the stage is slow.
  return `SELECT punches.id, punches.code, punches.siId, punches.timeMs, punches.runTimeMs, ranked.position,
      competitors.firstname, competitors.lastname, competitors.registration,
      classes.name AS class_name
    FROM (
      SELECT * FROM punches
        WHERE punches.stageId = ${sqlInt(stage)}
          ${codeFilter}
          ${classFilter}
        ORDER BY punches.id DESC
        LIMIT ${RECENT_PUNCHES_LIMIT}
    ) AS punches
    LEFT JOIN runs ON runs.id = punches.runId
    LEFT JOIN competitors ON competitors.id = runs.competitorId
    LEFT JOIN classes ON classes.id = competitors.classId
    LEFT JOIN (
      SELECT id, RANK() OVER (PARTITION BY classId, station ORDER BY runTimeMs) AS position
        FROM (
          SELECT punches.id, punches.runTimeMs, competitors.classId, ${station} AS station,
              ROW_NUMBER() OVER (PARTITION BY punches.runId, ${station} ORDER BY punches.runTimeMs, punches.id) AS nth
            FROM punches
            INNER JOIN runs ON runs.id = punches.runId
            INNER JOIN competitors ON competitors.id = runs.competitorId
            WHERE punches.stageId = ${sqlInt(stage)}
              ${codeFilter}
              ${classFilter}
              AND punches.runTimeMs > 0
              AND punches.timeMs < ${UNREAL_TIME_MSEC}
              AND competitors.classId IS NOT NULL
              AND runs.isRunning = true
              AND NOT (${RUN_FLAGS.map(flag => `runs.${flag}`).join(" OR ")})
        ) AS firsts
        WHERE nth = 1
    ) AS ranked ON ranked.id = punches.id
    ORDER BY punches.id DESC`;
}

/** SELECT list of the runs / late entries queries, it has to match `SqlRunnerRowSchema`. */
const RUNNER_ROW_COLUMNS = `runs.id AS run_id, runs.siid, runs.starttimems,
  competitors.id AS competitor_id, competitors.firstname, competitors.lastname, competitors.registration,
  qxchanges.id AS qxchange_id, qxchanges.created AS qxchange_created,
  qxchanges.status AS qxchange_status, qxchanges.status_message AS qxchange_status_message,
  qxchanges.paid AS qxchange_paid,
  qxchanges.data AS qxchange_data, qxchanges.user_id AS qxchange_user_id`;

/** Running runs of a class in the stage, each with its pending late entry if any; see `parseRunnerRows`. */
export function runsQuery(classId: number, stage: number): string {
  return `SELECT ${RUNNER_ROW_COLUMNS},
      classes.name AS class_name
    FROM runs
    INNER JOIN competitors ON runs.competitorid = competitors.id
    INNER JOIN classes ON competitors.classid = classes.id
    LEFT JOIN qxchanges ON runs.id = qxchanges.foreign_id AND qxchanges.foreign_table = 'runs'
      AND qxchanges.data_type = 'LateEntry'
      AND qxchanges.status = 'Pending'
    WHERE runs.stageid = ${sqlInt(stage)}
      AND competitors.classid = ${sqlInt(classId)}
      AND runs.isRunning = true
    ORDER BY runs.starttimems ASC`;
}

/**
 * Late entries of the stage, newest first; see `parseRunnerEntryRows`.
 * @param ownerId when set, only this user's ones.
 * @param changeId when set, only this one.
 */
export function lateEntriesQuery(stage: number, ownerId: string | undefined, changeId?: number): string {
  const ownerFilter = ownerId === undefined ? "" : `AND qxchanges.user_id = ${sqlQuotedString(ownerId)}`;
  const changeFilter = changeId === undefined ? "" : `AND qxchanges.id = ${sqlInt(changeId)}`;
  return `SELECT ${RUNNER_ROW_COLUMNS},
      COALESCE(classes.name, qxclasses.name) AS class_name
    FROM qxchanges
    LEFT JOIN runs ON runs.id = qxchanges.foreign_id AND qxchanges.foreign_table = 'runs' AND qxchanges.data_type = 'LateEntry'
    LEFT JOIN competitors ON runs.competitorid = competitors.id
    LEFT JOIN classes ON competitors.classid = classes.id
    LEFT JOIN classes AS qxclasses ON qxclasses.id = qxchanges.foreign_id AND qxchanges.foreign_table = 'classes' AND qxchanges.data_type = 'LateEntry'
    WHERE qxchanges.stage_id = ${sqlInt(stage)}
      ${ownerFilter}
      ${changeFilter}
    ORDER BY qxchanges.id DESC`;
}

/** Runs with their class names, the targets of queued late entries; see `queuedLateEntryRows`. */
export function runInfosQuery(runIds: number[]): string {
  if (runIds.length === 0) throw new Error("No run to query");
  return `SELECT runs.id AS run_id, runs.siid, runs.starttimems,
      competitors.id AS competitor_id, competitors.firstname, competitors.lastname, competitors.registration,
      classes.name AS class_name
    FROM runs
    INNER JOIN competitors ON runs.competitorid = competitors.id
    LEFT JOIN classes ON competitors.classid = classes.id
    WHERE runs.id IN (${runIds.map(sqlInt).join(", ")})`;
}

export function classNamesQuery(classIds: number[]): string {
  if (classIds.length === 0) throw new Error("No class to query");
  return `SELECT id, name FROM classes WHERE id IN (${classIds.map(sqlInt).join(", ")})`;
}

const RUN_FLAG_COLUMNS = RUN_FLAGS.map(flag => `runs.${flag}`).join(", ");

/** Running runs of a class in the stage with their result fields; see `parseResultRows`. */
export function resultsQuery(classId: number, stage: number): string {
  return `SELECT runs.id, runs.starttimems, runs.timems, ${RUN_FLAG_COLUMNS},
      competitors.id as competitor_id, competitors.firstname, competitors.lastname, competitors.registration
    FROM runs
    INNER JOIN competitors ON runs.competitorid = competitors.id
    WHERE runs.stageid = ${sqlInt(stage)}
      AND competitors.classid = ${sqlInt(classId)}
      AND runs.isRunning = true`;
}

/** Running runs of the classes in the stage with their result fields and `class_id`; see `parseClassResultRows`. */
export function stageResultsQuery(classIds: number[], stage: number): string {
  if (classIds.length === 0) throw new Error("No class to query the results of");
  return `SELECT runs.id, runs.starttimems, runs.timems, ${RUN_FLAG_COLUMNS},
      competitors.id as competitor_id, competitors.firstname, competitors.lastname, competitors.registration,
      competitors.classid AS class_id
    FROM runs
    INNER JOIN competitors ON runs.competitorid = competitors.id
    WHERE runs.stageid = ${sqlInt(stage)}
      AND competitors.classid IN (${classIds.map(sqlInt).join(", ")})
      AND runs.isRunning = true`;
}

/** Columns of the runs table in the Runs tab queries, see `parseRunRows`. */
const RUN_COLUMNS = `runs.id, runs.isrunning, runs.siid, runs.starttimems, runs.finishtimems, runs.penaltytimems, runs.timems, ${RUN_FLAG_COLUMNS},
      ${CARD_FLAGS.map(flag => `runs.${flag}`).join(", ")}`;

/** SELECT list of the Runs tab queries with the competitor, see `parseRunRows`. */
const COMPETITOR_AND_RUN_COLUMNS = `${RUN_COLUMNS},
      competitors.id AS competitor_id, competitors.firstname, competitors.lastname, competitors.registration`;

/** All runs of a class in the stage for the Runs tab, also the not running ones; see `parseRunRows`. */
export function classRunsQuery(classId: number, stage: number): string {
  return `SELECT ${COMPETITOR_AND_RUN_COLUMNS}
    FROM runs
    INNER JOIN competitors ON runs.competitorid = competitors.id
    WHERE runs.stageid = ${sqlInt(stage)}
      AND competitors.classid = ${sqlInt(classId)}`;
}

/** SI numbers in the event's table of rented cards. */
export const RENTED_CARDS_QUERY = "SELECT siid FROM lentcards WHERE NOT ignored";

/**
 * Last cards read out in the stage, newest first, with the run, competitor and class if any; see `parseCardRows`.
 * The columns of the run are named as in `resultsQuery`, its `id` is null when no run is assigned to the card.
 * @param filter only the cards with the `ids`, only those whose receipt is not printed
 */
export function recentCardsQuery(stage: number, filter: { ids?: number[]; unprinted?: boolean } = {}): string {
  const cardFilter = [
    filter.ids && `AND cards.id IN (${filter.ids.map(sqlInt).join(", ")})`,
    filter.unprinted && "AND cards.printerConnectionId IS NULL",
  ].filter(Boolean).join(" ");
  return `SELECT cards.id AS card_id, cards.siId, cards.checkTime, cards.startTime, cards.finishTime, cards.runIdAssignError, cards.printerConnectionId,
      runs.id, runs.starttimems, runs.timems, ${RUN_FLAG_COLUMNS},
      competitors.id AS competitor_id, competitors.firstname, competitors.lastname, competitors.registration,
      classes.name AS class_name
    FROM cards
    LEFT JOIN runs ON runs.id = cards.runId
    LEFT JOIN competitors ON competitors.id = runs.competitorId
    LEFT JOIN classes ON classes.id = competitors.classId
    WHERE cards.stageId = ${sqlInt(stage)}
      ${cardFilter}
    ORDER BY cards.id DESC
    LIMIT ${RECENT_CARDS_LIMIT}`;
}

/** The card by its `cards` ID, see `parseReadCard`. */
export function cardQuery(cardId: number): string {
  return `SELECT id, siId, checkTime, startTime, finishTime, punches
    FROM cards
    WHERE id = ${sqlInt(cardId)}`;
}

/** The last card read out for the run, see `parseReadCard`. */
export function runCardQuery(runId: number): string {
  return `SELECT id, siId, checkTime, startTime, finishTime, punches
    FROM cards
    WHERE runId = ${sqlInt(runId)}
    ORDER BY id DESC
    LIMIT 1`;
}

/**
 * The competitor's runs in all the stages with the stage ID, see `parseStageRunRows`. Without the competitor's fields,
 * they are the same in every stage and the caller has them already.
 */
export function competitorRunsQuery(competitorId: number): string {
  return `SELECT ${RUN_COLUMNS}, runs.competitorid AS competitor_id, runs.stageid
    FROM runs
    WHERE runs.competitorid = ${sqlInt(competitorId)}
    ORDER BY runs.stageid, runs.id`;
}

/** IDs of the competitor's runs in all the stages. */
export function competitorRunIdsQuery(competitorId: number): string {
  return `SELECT id FROM runs WHERE competitorid = ${sqlInt(competitorId)} ORDER BY stageid, id`;
}

export function registrationQuery(registration: string): string {
  return `SELECT * FROM registrations WHERE registrations.registration = ${sqlQuotedString(registration)}`;
}

/** Letters with diacritics by their base letter. */
const LETTER_VARIANTS: Record<string, string> = {
  a: "áäàâãåąă", c: "čćç", d: "ďđ", e: "éěëèêęė", g: "ğģ", i: "íìîïį", k: "ķ", l: "ĺľłļ", n: "ňńñņ",
  o: "óöôőòõø", r: "řŕ", s: "šśşș", t: "ťţț", u: "úůüűùûųū", y: "ýÿ", z: "žźż",
};
const BASE_LETTERS = new Map(Object.entries(LETTER_VARIANTS).flatMap(([base, variants]) => [...variants].map(v => [v, base] as const)));

/**
 * SQLite GLOB pattern matching the text regardless of case and diacritics, without the surrounding wildcards.
 * LIKE ignores the case of ASCII letters only and doesn't know diacritics at all.
 */
export function globPattern(text: string): string {
  return [...text.normalize("NFC").toLowerCase()].map(char => {
    if ("*?[".includes(char)) return `[${char}]`;
    const base = BASE_LETTERS.get(char) ?? char;
    const letters = base + (LETTER_VARIANTS[base] ?? "");
    const upper = letters.toUpperCase();
    return upper === letters ? char : `[${letters}${upper}]`;
  }).join("");
}

const SEARCH_LIMIT = 50;

/** GLOB patterns of the words of the text, at least one. */
function searchPatterns(text: string): string[] {
  const patterns = text.split(/\s+/).filter(word => word).map(globPattern);
  if (patterns.length === 0) throw new Error("Empty search text");
  return patterns;
}

/**
 * Registrations containing all the words of the text in the name or registration,
 * those with the last name or registration starting with the first word go first.
 */
export function searchRegistrationsQuery(text: string): string {
  const patterns = searchPatterns(text);
  const searched = "COALESCE(lastname, '') || ' ' || COALESCE(firstname, '') || ' ' || COALESCE(registration, '')";
  const start = sqlQuotedString(`${patterns[0]}*`);
  return `SELECT firstname, lastname, registration, siid
    FROM registrations
    WHERE ${patterns.map(pattern => `(${searched}) GLOB ${sqlQuotedString(`*${pattern}*`)}`).join(" AND ")}
    ORDER BY COALESCE(lastname GLOB ${start}, 0) OR COALESCE(registration GLOB ${start}, 0) DESC,
      lastname, firstname, registration
    LIMIT ${SEARCH_LIMIT}`;
}

/**
 * Runs of the stage, also the not running ones, containing all the words of the text in the runner's name, registration,
 * class or SI number, those with the last name, registration or SI number starting with the first word go first;
 * see `parseFoundRuns`.
 */
export function searchRunsQuery(stage: number, text: string): string {
  const patterns = searchPatterns(text);
  const columns = ["competitors.lastname", "competitors.firstname", "competitors.registration", "classes.name", "runs.siid"];
  const searched = columns.map(column => `COALESCE(${column}, '')`).join(" || ' ' || ");
  const start = sqlQuotedString(`${patterns[0]}*`);
  return `SELECT ${COMPETITOR_AND_RUN_COLUMNS}, classes.name AS class_name
    FROM runs
    INNER JOIN competitors ON competitors.id = runs.competitorid
    LEFT JOIN classes ON classes.id = competitors.classid
    WHERE runs.stageid = ${sqlInt(stage)}
      AND ${patterns.map(pattern => `(${searched}) GLOB ${sqlQuotedString(`*${pattern}*`)}`).join(" AND ")}
    ORDER BY ${["competitors.lastname", "competitors.registration", "runs.siid"].map(column => `COALESCE(${column} GLOB ${start}, 0)`).join(" OR ")} DESC,
      competitors.lastname, competitors.firstname, runs.id
    LIMIT ${SEARCH_LIMIT}`;
}
