import type { StaffProfileShowcase } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import { Avatar, Button, Chip, Icon, Surface } from "@duna/ui/tideline";
import Link from "next/link";
import { PageSection } from "../shell/page-header";
import { ProfileGallery } from "./profile-gallery";
import { ProfilePlayerLink } from "./profile-player-link";
import { ProfilePortrait } from "./profile-portrait";
import { firstName } from "./team-model";

/**
 * A member's Profile tab: their photo and Duna player profile on one light
 * feature surface, then the playing and coaching gallery. Every control is
 * checked again on the server.
 */
export function MemberProfile({
  name,
  roleLine,
  showcase,
}: {
  readonly name: string;
  /** "Coach · Contractor (1099)" */
  readonly roleLine: string;
  readonly showcase: StaffProfileShowcase;
}) {
  const target = {
    organizationId: showcase.organizationId,
    staffProfileId: showcase.staffProfileId,
    personId: showcase.personId,
  };
  const first = firstName(name);
  return (
    <>
      <Surface as="section" className="team-hero" variant="first-light">
        <div className="team-hero__photo">
          <ProfilePortrait
            canEdit={showcase.canEdit}
            name={name}
            target={target}
            url={showcase.portrait?.url}
          />
        </div>
        <div className="team-hero__about">
          <p className="team-hero__eyebrow">{roleLine}</p>
          <p className="team-body">
            {showcase.isSelf
              ? "This is how players and the team see you. A clear, recent photo and a few action shots go a long way."
              : `How players and the team see ${first}.`}
          </p>
        </div>
        <div className="team-hero__player">
          <h3 className="team-hero__label">
            <Icon name="player" size="inline" /> Duna player profile
          </h3>
          <ProfilePlayerLink
            canUnlink={showcase.canUnlink}
            isMinor={showcase.isMinor}
            isSelf={showcase.isSelf}
            link={showcase.playerLink}
            name={name}
            personId={showcase.personId}
            selfHasPlayerProfile={showcase.selfHasPlayerProfile}
          />
        </div>
      </Surface>

      <PageSection id="member-gallery" title="Playing and coaching">
        <ProfileGallery
          canEdit={showcase.canEdit}
          isMinor={showcase.isMinor}
          items={showcase.gallery}
          limit={showcase.galleryLimit}
          name={name}
          target={target}
        />
      </PageSection>
    </>
  );
}

/**
 * The profile at a glance on Overview: photo, player link and the first
 * few gallery items, with the way into the Profile tab.
 */
export function MemberProfilePreview({
  name,
  personId,
  showcase,
}: {
  readonly name: string;
  readonly personId: string;
  readonly showcase: StaffProfileShowcase;
}) {
  const first = firstName(name);
  const href = hqHref("teamMemberProfile", { personId });
  const link = showcase.playerLink;
  const strip = showcase.gallery.slice(0, 5);
  const missing = [
    showcase.portrait ? undefined : "a photo",
    showcase.gallery.length > 0 ? undefined : "action shots",
  ].filter(Boolean);
  return (
    <PageSection
      aside={
        <Link className="team-link" href={href}>
          {showcase.canEdit ? "Edit profile" : "Open profile"}
        </Link>
      }
      id="member-profile"
      title="Profile"
    >
      <div className="team-glance">
        <Avatar
          className="team-glance__photo"
          name={name}
          src={showcase.portrait?.url}
        />
        <div className="team-glance__facts">
          <div className="team-chips">
            {link.state === "linked" ? (
              <Chip tone="positive">
                <Icon name="player" size="chip" /> Player profile linked
              </Chip>
            ) : link.state === "pending" ? (
              <Chip tone="info">Player link waiting</Chip>
            ) : (
              <Chip>No player profile linked</Chip>
            )}
            {link.state === "linked" && link.player.rating ? (
              <Chip kind="metric" value={link.player.rating.display.toFixed(2)}>
                Duna Rating
              </Chip>
            ) : null}
            <Chip kind="metric" value={showcase.gallery.length}>
              Photos and clips
            </Chip>
          </div>
          {missing.length > 0 && showcase.canEdit ? (
            <p className="team-quiet">
              {showcase.isSelf ? "Your" : `${first}'s`} profile has no{" "}
              {missing.join(" or ")} yet.
            </p>
          ) : null}
        </div>
        {strip.length > 0 ? (
          <ul
            aria-label={`${first}'s latest photos`}
            className="team-glance__strip"
          >
            {strip.map((item) => (
              <li key={item.id}>
                {item.mediaType === "video" ? (
                  <span className="team-glance__clip">
                    <Icon name="media-play" />
                    <span className="td-sr">{item.caption ?? "Clip"}</span>
                  </span>
                ) : (
                  <img
                    alt={item.altText ?? item.caption ?? ""}
                    loading="lazy"
                    src={item.url}
                  />
                )}
              </li>
            ))}
          </ul>
        ) : showcase.canEdit ? (
          <Button
            href={href}
            icon={<Icon name="upload" />}
            size="sm"
            variant="secondary"
          >
            Add photos
          </Button>
        ) : null}
      </div>
    </PageSection>
  );
}
