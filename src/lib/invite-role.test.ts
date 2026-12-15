import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inviteRolePhrase } from "./invite-role";

const churchTemplates = [
  { key: "CHAIR", name: "Chairperson" },
  { key: "SECRETARY", name: "Secretary" },
  { key: "MEMBER", name: "Member" },
  { key: "SUPERVISORY_HEAD", name: "General Overseer" },
  { key: "SUPERVISORY_SECRETARY", name: "General Secretary" },
  { key: "SUPERVISORY_MEMBER", name: "Presbytery member" },
];

describe("inviteRolePhrase", () => {
  it("uses the church governance title and group name", () => {
    assert.equal(
      inviteRolePhrase({
        targetType: "SUPERVISORY",
        customTitle: "HEAD",
        isSupervisoryHead: true,
        supervisoryLabel: "Presbytery",
        roleTemplates: churchTemplates,
      }),
      "General Overseer of the Presbytery",
    );
  });

  it("does not repeat the group when the title already names it", () => {
    assert.equal(
      inviteRolePhrase({
        targetType: "SUPERVISORY",
        customTitle: "MEMBER",
        supervisoryLabel: "Presbytery",
        roleTemplates: churchTemplates,
      }),
      "a Presbytery member",
    );
  });

  it("uses the committee role template name", () => {
    assert.equal(
      inviteRolePhrase({
        targetType: "COMMITTEE",
        title: "CHAIR",
        roleTemplates: churchTemplates,
      }),
      "Chairperson",
    );
    assert.equal(
      inviteRolePhrase({
        targetType: "COMMITTEE",
        title: "MEMBER",
        roleTemplates: churchTemplates,
      }),
      "a member",
    );
  });

  it("names org admin and plain membership", () => {
    assert.equal(
      inviteRolePhrase({ targetType: "ORG_ADMIN", orgRole: "ORG_ADMIN" }),
      "an organization admin",
    );
    assert.equal(
      inviteRolePhrase({ targetType: "ORGANIZATION", orgRole: "ORG_PARTICIPANT" }),
      "a member",
    );
    assert.equal(
      inviteRolePhrase({ targetType: "ORGANIZATION", orgRole: "ORG_TECH" }),
      "Org Tech",
    );
  });

  it("keeps a custom committee title", () => {
    assert.equal(
      inviteRolePhrase({
        targetType: "COMMITTEE",
        title: "CUSTOM",
        customTitle: "Treasurer",
      }),
      "Treasurer",
    );
  });
});
