import { describe, expect, it } from "vitest";
import { analyseStatuteQuery, conceptSections, normaliseLegalQuery } from "./query";

describe("normaliseLegalQuery", () => {
  it("maps Hinglish legal words and drops filler", () => {
    expect(normaliseLegalQuery("murder ki saza IPC mein kya hai?")).toBe("murder punishment IPC");
    expect(normaliseLegalQuery("agrim jamanat kaise milti hai")).toBe("anticipatory bail");
    expect(normaliseLegalQuery("dhara 498A")).toBe("section 498A");
  });

  it("keeps act names, numbers and punctuation inside words", () => {
    expect(normaliseLegalQuery("Sec. 482 Cr.P.C. quashing")).toBe("Sec. 482 Cr.P.C. quashing");
  });
});

describe("analyseStatuteQuery", () => {
  it("takes act names out of the search words and returns them as scope", () => {
    const a = analyseStatuteQuery("What is the punishment for murder under IPC?");
    expect(a.acts).toEqual(["IPC"]);
    expect(a.terms).toEqual(["punishment", "murder"]);
    expect(a.terms).not.toContain("ipc");
  });

  it("recognises CrPC in its usual spellings", () => {
    expect(analyseStatuteQuery("anticipatory bail under Cr.P.C.").acts).toEqual(["CRPC"]);
    expect(analyseStatuteQuery("bail crpc").acts).toEqual(["CRPC"]);
    expect(analyseStatuteQuery("Code of Criminal Procedure remand").acts).toEqual(["CRPC"]);
  });

  it("does not search section numbers as words", () => {
    expect(analyseStatuteQuery("bail in 498A IPC case").terms).toEqual(["bail"]);
  });

  it("points concepts at their sections", () => {
    expect(analyseStatuteQuery("anticipatory bail under CrPC").concepts).toEqual([{ actId: "CRPC", sectionNo: "438" }]);
    expect(analyseStatuteQuery("How to file an FIR").concepts).toEqual([{ actId: "CRPC", sectionNo: "154" }]);
    expect(analyseStatuteQuery("cheque bounce complaint").concepts[0]).toEqual({ actId: "NIA", sectionNo: "138" });
  });
});

describe("conceptSections", () => {
  it("prefers the more specific concept and keeps question order", () => {
    expect(conceptSections("gang rape")).toEqual([{ actId: "IPC", sectionNo: "376D" }]);
    expect(conceptSections("attempt to murder")).toEqual([{ actId: "IPC", sectionNo: "307" }]);
    expect(conceptSections("culpable homicide vs murder").map((r) => r.sectionNo)).toEqual(["299", "304", "300", "302"]);
  });

  it("finds nothing in an unrelated question", () => {
    expect(conceptSections("limitation for a civil suit on a promissory note")).toEqual([]);
  });
});

describe("act names and concepts survive normalisation", () => {
  it("keeps multi-word act names and concept phrases intact", () => {
    expect(analyseStatuteQuery("RTI: Right to Information appeal").acts).toEqual(["RTI"]);
    expect(analyseStatuteQuery("attempt to murder under the Indian Penal Code").concepts).toEqual([{ actId: "IPC", sectionNo: "307" }]);
    expect(analyseStatuteQuery("attempt to murder under the Indian Penal Code").acts).toEqual(["IPC"]);
  });
});
