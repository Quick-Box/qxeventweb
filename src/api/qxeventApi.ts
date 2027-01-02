import type { RpcValue } from "libshv-js";
import { instance, number, parse } from "valibot";

import { useAppConfig } from "~/context/AppConfig";
import { useWsClient } from "~/context/WsClient";
import { callRpcMethod } from "~/lib/rpc";
import { createSqlTable } from "~/lib/SqlTable";
import { makeMapRecursive, rpcMapToObject } from "~/lib/utils";
import { parseEventConfig, type EventConfig } from "~/lib/eventConfig";
import type { SettingsChange } from "~/lib/eventSettings";
import { parseClassDefs, parseClassOverviews, parseCourseCodes, type ClassDef, type ClassOverview } from "~/lib/classDef";
import { ImportCoursesResultSchema, type ImportCoursesResult } from "~/lib/courseImport";
import { optionalNumber, parseClassResultRows, parseResultRows, rankResults, type ResultRow } from "~/lib/results";
import { deleteCompetitorRpcParams, insertCompetitorRpcParams, insertCompetitorRunsRpcParams, saveCompetitorRunsRpcParams, setCardPrinterRpcParams, swapStartsRpcParams, updateRunRpcParams, type RunChange } from "~/lib/runEdit";
import { parsePunchRows, type PunchRow } from "~/lib/punch";
import { parseCardRows, parseReadCard, type CardRow, type ReadCard } from "~/lib/card";
import { inflate, parseSnapshotStat, readChunks } from "~/lib/pullDb";
import { checkQbeData, deflate, parseMaxWrite, sha1, writeChunks } from "~/lib/pushDb";
import { parseFoundRuns, parseRunRows, parseStageRunRows, sortRuns, type FoundRun, type RunRow } from "~/lib/runs";
import { changeRunId, lateEntryRpcParams, parseQueuedLateEntries, parseRunnerEntryRows, parseRunnerRows, queuedLateEntryRows, type LateEntry, type QxChange, type RunnerEntryRow } from "~/lib/runnerEntry";
import {
  CreateEventParamSchema,
  CreateEventResultSchema,
  EventIdParamSchema,
  EventRecordSchema,
  EventRecordTableSchema,
  CreateEventOrisImportParamSchema,
  OpenEventResultSchema,
  UpdateEventRecordParamSchema,
  type EventRecord,
  type EventTableRecord,
} from "~/schema/event-record-schema";
import { CONFIG_QUERY, RENTED_CARDS_QUERY, cardQuery, classNamesQuery, classOverviewsQuery, classRunsQuery, courseCodesQuery, classesQuery, competitorRunIdsQuery, competitorRunsQuery, lateEntriesQuery, recentCardsQuery, recentPunchesQuery, registrationQuery, resultsQuery, runCardQuery, runCourseCodesQuery, runInfosQuery, runsQuery, searchRegistrationsQuery, searchRunsQuery, stageResultsQuery } from "./sql";

/** Parses the `eventRecord` result or the `eventRecordChng` signal param. */
export function parseEventRecord(value: unknown): EventRecord {
  return parse(EventRecordSchema, rpcMapToObject(value));
}

export type Registration = { registration?: string; firstname?: string; lastname?: string; siid?: number };

/**
 * Typed qxeventd API over the current broker connection: each method makes the RPC call
 * and validates / parses its result, so components deal with neither SHV paths nor wire formats.
 * Has to be called in a component (it reads the WS client and config contexts).
 */
export function useQxEventApi() {
  const { wsClient } = useWsClient();
  const config = useAppConfig();

  const call = (path: string, method: string, params?: RpcValue) => callRpcMethod(wsClient(), path, method, params);
  const callEventCtl = (method: string, params?: RpcValue) => call(config.eventCtlApiPath(), method, params);
  const query = (eventId: number, sql: string) => call(config.eventSqlApiPath(eventId), "query", [sql]);
  const eventIdParam = (eventId: number) => makeMapRecursive(parse(EventIdParamSchema, { event_id: eventId }));

  const createEvent = async (owner: string): Promise<number> => {
    const result = await callEventCtl("createEvent", makeMapRecursive(parse(CreateEventParamSchema, { owner })));
    return parse(CreateEventResultSchema, rpcMapToObject(result)).event_id;
  };
  const deleteEvent = async (eventId: number): Promise<void> => {
    const result = await callEventCtl("deleteEvent", eventIdParam(eventId));
    if (!result) throw new Error("Failed to delete event");
  };

  return {
    // qxeventd event registry

    listEvents: async (): Promise<EventTableRecord[]> =>
      parse(EventRecordTableSchema, await callEventCtl("listEvents")),

    /** @returns the new event's id */
    createEvent,

    /** Creates an event with the data of the ORIS event, it can take tens of seconds.
     * qxeventd sends delay responses meanwhile, so the call does not time out. @returns the new event's id */
    createEventOrisImport: async (orisId: number, owner: string): Promise<number> => {
      const params = parse(CreateEventOrisImportParamSchema, { oris_id: orisId, owner });
      return parse(CreateEventResultSchema, rpcMapToObject(await callEventCtl("createEventOrisImport", makeMapRecursive(params)))).event_id;
    },

    /** Creates an event with the DB of a QuickEvent *.qbe file, qxeventd sets the event record by the DB config.
     * The event is deleted when the import fails.
     * @param onProgress see `writeChunks`
     * @returns the new event's id */
    createEventQbeImport: async (qbe: ArrayBuffer, owner: string, onProgress?: (done: number) => void): Promise<number> => {
      checkQbeData(qbe);
      const [compressed, checksum] = await Promise.all([deflate(qbe), sha1(qbe)]);
      const eventId = await createEvent(owner);
      try {
        const path = `${config.eventApiPath(eventId)}/pushDb`;
        const maxWrite = parseMaxWrite(await call(path, "stat"));
        await writeChunks(compressed, maxWrite, (offset, chunk) => call(path, "write", [offset, chunk]), onProgress);
        // Checks, migrates and installs the DB
        await call(path, "commit", checksum);
      } catch (error) {
        // Do not leave a blank event behind.
        await deleteEvent(eventId).catch(e => console.error(`Error deleting incomplete event ${eventId}:`, e));
        throw error;
      }
      return eventId;
    },

    /** Event record, its `api_token` is set for the owner, the token holder and super users (Service access) only. Changes are signalled by `eventRecordChng`, see `parseEventRecord`. */
    eventRecord: async (eventId: number): Promise<EventRecord> =>
      parseEventRecord(await callEventCtl("eventRecord", eventIdParam(eventId))),

    updateEventRecord: async (eventId: number, change: Record<string, RpcValue>): Promise<void> => {
      const params = parse(UpdateEventRecordParamSchema, { event_id: eventId, change });
      await callEventCtl("updateEventRecord", makeMapRecursive({ event_id: params.event_id, change: makeMapRecursive(params.change) }));
    },

    deleteEvent,

    /** Opens the event DB in qxeventd, @returns its mount point */
    openEvent: async (eventId: number): Promise<string> =>
      parse(OpenEventResultSchema, rpcMapToObject(await callEventCtl("openEvent", eventIdParam(eventId)))).mount_point,

    // Event DB

    /** Snapshot of the event DB as a QuickEvent *.qbe file (SQLite database), shared with the users downloading it
     * at the same time, so it can be older than this call, see `created`. For signed-in users only.
     * @param onProgress see `readChunks` */
    downloadEventDb: async (eventId: number, onProgress?: (done: number) => void): Promise<{ data: ArrayBuffer; created: Date }> => {
      const path = `${config.eventApiPath(eventId)}/pullDb`;
      await call(path, "snapshot");
      const stat = parseSnapshotStat(await call(path, "stat"));
      const created = new Date(Date.now() - stat.ageMsec);
      const chunks = await readChunks(
        stat,
        // Fails when the snapshot was replaced meanwhile
        async (offset, size) => parse(instance(ArrayBuffer), await call(path, "read", [offset, size, stat.generation])),
        onProgress,
      );
      return { data: await inflate(chunks), created };
    },

    readEventConfig: async (eventId: number): Promise<EventConfig> =>
      parseEventConfig(await query(eventId, CONFIG_QUERY)),

    /** Saves the changes one by one, so a part of them can be saved when it fails; saving them again is safe.
     * qxeventd updates the event record with them. For the owner only, in Master and Replica DB mode,
     * in the latter one they are saved in QuickEvent, without the current stage. */
    saveEventConfig: async (eventId: number, changes: SettingsChange[]): Promise<void> => {
      for (const { field, value } of changes) await call(`${config.eventApiPath(eventId)}/config/${field}`, "set", value);
    },

    listClasses: async (eventId: number, stage: number): Promise<ClassDef[]> =>
      parseClassDefs(await query(eventId, classesQuery(stage))),

    /** Classes of the stage with their runner counts. */
    listClassOverviews: async (eventId: number, stage: number): Promise<ClassOverview[]> =>
      parseClassOverviews(await query(eventId, classOverviewsQuery(stage))),

    /** Course codes in their order, see `courseCodesQuery`. */
    listCourseCodes: async (eventId: number, courseId: number): Promise<number[]> =>
      parseCourseCodes(await query(eventId, courseCodesQuery(courseId))),

    /** Replaces the courses of the stage with those of the IOF XML 3.0 `CourseData`. For organizers only, in Master DB mode. */
    importCourses: async (eventId: number, stage: number, iofXml: string): Promise<ImportCoursesResult> =>
      parse(ImportCoursesResultSchema, rpcMapToObject(await call(config.eventApiPath(eventId), "importCoursesOcadIofXml3", makeMapRecursive({ stage_id: stage, iof_xml: iofXml })))),

    /** Like `importCourses`, but from the courses TXT exported by OCAD. */
    importCoursesTxt: async (eventId: number, stage: number, txt: string): Promise<ImportCoursesResult> =>
      parse(ImportCoursesResultSchema, rpcMapToObject(await call(config.eventApiPath(eventId), "importCoursesOcadTxt", makeMapRecursive({ stage_id: stage, txt })))),

    /** Last received punches of the stage, newest first; only those of the station and class when set, see `recentPunchesQuery`. */
    listRecentPunches: async (eventId: number, stage: number, filter: { code?: number; classId?: number } = {}): Promise<PunchRow[]> =>
      parsePunchRows(await query(eventId, recentPunchesQuery(stage, filter))),

    listRuns: async (eventId: number, classId: number, stage: number): Promise<RunnerEntryRow[]> =>
      parseRunnerRows(await query(eventId, runsQuery(classId, stage))),

    /** Ranked results, see `rankResults`. */
    listResults: async (eventId: number, classId: number, stage: number): Promise<ResultRow[]> =>
      rankResults(parseResultRows(await query(eventId, resultsQuery(classId, stage)))),

    /** Ranked results of the classes by class ID, a class without runners is missing. */
    listStageResults: async (eventId: number, classIds: number[], stage: number): Promise<Map<number, ResultRow[]>> =>
      classIds.length === 0 ? new Map() : parseClassResultRows(await query(eventId, stageResultsQuery(classIds, stage))),

    /** Runs of the Runs tab sorted by start time. */
    listClassRuns: async (eventId: number, classId: number, stage: number): Promise<RunRow[]> =>
      sortRuns(parseRunRows(await query(eventId, classRunsQuery(classId, stage)))),

    /** Saves the changed run columns, at least one is required. For organizers only, in Master and Replica DB mode. */
    updateRun: async (eventId: number, runId: number, run: RunChange["run"]): Promise<void> => {
      await call(config.eventApiPath(eventId), "updateRun", updateRunRpcParams(runId, run));
    },

    /** Swaps the start times of two runs, see `swapStartsRpcParams`. Same rights as for `updateRun`. */
    swapStarts: async (eventId: number, a: RunRow, b: RunRow): Promise<void> => {
      await call(config.eventApiPath(eventId), "transactionBatch", swapStartsRpcParams(a, b));
    },

    /** Saves the competitor and their runs in a single transaction, see `saveCompetitorRunsRpcParams`. */
    saveCompetitorRuns: async (eventId: number, ...args: Parameters<typeof saveCompetitorRunsRpcParams>): Promise<void> => {
      await call(config.eventApiPath(eventId), "transactionBatch", saveCompetitorRunsRpcParams(...args));
    },

    /** Adds a competitor to the class, @returns its ID. Their runs have to be inserted separately. */
    insertCompetitor: async (eventId: number, classId: number, competitor: RunChange["competitor"]): Promise<number> =>
      parse(number(), await call(config.eventApiPath(eventId), "updateCompetitor", insertCompetitorRpcParams(classId, competitor))),

    /** Adds the runs of a just inserted competitor in a single transaction, see `insertCompetitorRunsRpcParams`. */
    insertCompetitorRuns: async (eventId: number, ...args: Parameters<typeof insertCompetitorRunsRpcParams>): Promise<void> => {
      await call(config.eventApiPath(eventId), "transactionBatch", insertCompetitorRunsRpcParams(...args));
    },

    /** SI numbers in the event's table of rented cards. */
    listRentedCards: async (eventId: number): Promise<number[]> => {
      const table = createSqlTable(await query(eventId, RENTED_CARDS_QUERY));
      return Array.from({ length: table.rowCount() }, (_, i) => parse(number(), table.get(i, "siid")));
    },

    /** Codes of the run's course in its stage, empty when the class has no course; see `runCourseCodesQuery`. */
    listRunCourseCodes: async (eventId: number, runId: number): Promise<number[]> =>
      parseCourseCodes(await query(eventId, runCourseCodesQuery(runId))),

    /** Last cards read out in the stage, newest first; see `recentCardsQuery` for the filter. */
    listRecentCards: async (eventId: number, stage: number, filter?: Parameters<typeof recentCardsQuery>[1]): Promise<CardRow[]> =>
      parseCardRows(await query(eventId, recentCardsQuery(stage, filter))),

    /** Marks the card as printed by the printer, or not printed when undefined. It fails when its printer is not `expected`.
     * QuickEvent does it in Replica DB mode, so the change gets to the event DB in qxeventd later. */
    setCardPrinter: async (eventId: number, cardId: number, printer: number | undefined, expected: number | undefined): Promise<void> => {
      await call(config.eventApiPath(eventId), "transactionBatch", setCardPrinterRpcParams(cardId, printer, expected));
    },

    /** Assigns the card to the run of its stage, its result is set from the card and it gets the SI number of the card,
     * optionally in the next stages too. For organizers only, in Master and Replica DB mode, QuickEvent has to be connected
     * in the latter one. */
    assignCard: async (eventId: number, cardId: number, runId: number, useSiInNextStages: boolean): Promise<void> => {
      await call(config.eventApiPath(eventId), "assignCard", makeMapRecursive({ card_id: cardId, run_id: runId, use_si_in_next_stages: useSiInNextStages }));
    },

    /** The card by its ID, undefined when it doesn't exist. */
    getCard: async (eventId: number, cardId: number): Promise<ReadCard | undefined> =>
      parseReadCard(await query(eventId, cardQuery(cardId))),

    /** The last card read out for the run, undefined when there is none. */
    getRunCard: async (eventId: number, runId: number): Promise<ReadCard | undefined> =>
      parseReadCard(await query(eventId, runCardQuery(runId))),

    /** The competitor's runs by stage ID, without the competitor's name and registration. */
    listCompetitorRuns: async (eventId: number, competitorId: number): Promise<Map<number, RunRow>> =>
      parseStageRunRows(await query(eventId, competitorRunsQuery(competitorId))),

    /** IDs of the competitor's runs in all the stages. */
    listCompetitorRunIds: async (eventId: number, competitorId: number): Promise<number[]> => {
      const table = createSqlTable(await query(eventId, competitorRunIdsQuery(competitorId)));
      return Array.from({ length: table.rowCount() }, (_, i) => parse(number(), table.get(i, "id")));
    },

    /** Deletes the competitor with the runs in a single transaction, see `deleteCompetitorRpcParams`. */
    deleteCompetitor: async (eventId: number, competitorId: number, runIds: number[]): Promise<void> => {
      await call(config.eventApiPath(eventId), "transactionBatch", deleteCompetitorRpcParams(competitorId, runIds));
    },

    /** @param ownerId when set, only this user's late entries */
    listLateEntries: async (eventId: number, stage: number, ownerId: string | undefined): Promise<RunnerEntryRow[]> =>
      parseRunnerEntryRows(await query(eventId, lateEntriesQuery(stage, ownerId))),

    /** One late entry of the stage, undefined when it is not there or not owned by `ownerId` (when set). */
    getLateEntry: async (eventId: number, stage: number, ownerId: string | undefined, changeId: number): Promise<RunnerEntryRow | undefined> =>
      parseRunnerEntryRows(await query(eventId, lateEntriesQuery(stage, ownerId, changeId)))[0],

    /** Finds the runner in the registrations, throws when there is not exactly one. */
    findRegistration: async (eventId: number, registration: string): Promise<Registration> => {
      const table = createSqlTable(await query(eventId, registrationQuery(registration)));
      if (table.rowCount() === 0) throw new Error(`No record found for registration ${registration}`);
      if (table.rowCount() > 1) throw new Error(`Multiple records found for registration ${registration}`);
      return {
        firstname: table.get(0, "firstname")?.toString(),
        lastname: table.get(0, "lastname")?.toString(),
        siid: optionalNumber(table.get(0, "siid")),
      };
    },

    /** Registrations matching a part of the name or registration, the best ones first. */
    searchRegistrations: async (eventId: number, text: string): Promise<Registration[]> => {
      const table = createSqlTable(await query(eventId, searchRegistrationsQuery(text)));
      return Array.from({ length: table.rowCount() }, (_, i) => ({
        registration: table.get(i, "registration")?.toString(),
        firstname: table.get(i, "firstname")?.toString(),
        lastname: table.get(i, "lastname")?.toString(),
        siid: optionalNumber(table.get(i, "siid")),
      }));
    },

    /** Runs of the start list of the stage matching a part of the name, registration, class or SI, the best ones first. */
    searchRuns: async (eventId: number, stage: number, text: string): Promise<FoundRun[]> =>
      parseFoundRuns(await query(eventId, searchRunsQuery(stage, text))),

    /** Late entries of the stage waiting for QuickEvent in Replica DB mode, newest first.
     * All of them for an organizer, only the own ones for the others. Changes are signalled by `queuedLateEntriesChng`. */
    listQueuedLateEntries: async (eventId: number, stage: number): Promise<RunnerEntryRow[]> => {
      const result = await call(config.eventApiPath(eventId), "queuedLateEntries", makeMapRecursive({ stage_id: stage }));
      const changes = parseQueuedLateEntries((result as unknown[]).map(rpcMapToObject));
      const runIds = [...new Set(changes.flatMap(change => changeRunId(change.lateEntry) ?? []))];
      const classIds = [...new Set(changes.flatMap(change => change.lateEntry.kind.NewEntry?.classId ?? []))];
      const [runs, classes] = await Promise.all([
        runIds.length > 0 ? query(eventId, runInfosQuery(runIds)) : undefined,
        classIds.length > 0 ? query(eventId, classNamesQuery(classIds)) : undefined,
      ]);
      const classNames = new Map<number, string>();
      if (classes !== undefined) {
        const table = createSqlTable(classes);
        for (let i = 0; i < table.rowCount(); i++) classNames.set(parse(number(), table.get(i, "id")), table.get(i, "name")?.toString() ?? "");
      }
      return queuedLateEntryRows(changes, runs, classNames);
    },

    /** Creates (no `change`) or updates a late entry, it is queued for QuickEvent in Replica DB mode. */
    updateLateEntry: async (eventId: number, stageId: number, change: QxChange | undefined, lateEntry: LateEntry): Promise<void> => {
      await call(config.eventApiPath(eventId), "updateLateEntry", lateEntryRpcParams(stageId, change, lateEntry));
    },

    /** Cancels a queued late entry, fails when QuickEvent has read it already. */
    cancelQueuedLateEntry: async (eventId: number, stageId: number, queuedId: number): Promise<void> => {
      await call(config.eventApiPath(eventId), "updateLateEntry", makeMapRecursive({ stage_id: stageId, queued_id: queuedId }));
    },
  };
}

export type QxEventApi = ReturnType<typeof useQxEventApi>;
