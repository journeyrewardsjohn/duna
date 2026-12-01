/**
 * Create: a session, a service, a good or a plan, in one flow. Choose what
 * it is, fill one page, and read the live summary of exactly what will be
 * saved and who is told before the one tap that saves it. Everything is
 * saved as a private draft; nothing typed is lost when a save fails or when
 * a person steps back to choose another kind.
 */
import * as Crypto from "expo-crypto";
import * as ImagePicker from "expo-image-picker";
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  Icon,
  Rise,
  Text,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import { useMemo, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useProRuntime } from "../../../runtime";
import { WindowBand } from "../../app/Band";
import { Row } from "../../app/ui";
import { Field, FormSection, ToggleRow } from "../../shared/form";
import { ChoiceChips } from "../live/parts";
import { classifyFailure, type Failure } from "../session/failure";
import { ActionButton, Notice } from "../session/parts";
import {
  GOOD_TYPES,
  KINDS,
  MAX_PHOTOS,
  PLAN_INTERVALS,
  PLAN_TYPES,
  SERVICE_DELIVERY,
  SERVICE_LENGTHS,
  SERVICE_TYPES,
  SESSION_HOURS,
  SESSION_LENGTHS,
  SESSION_TYPES,
  addPhotos,
  createSummary,
  dateKey,
  draftIssues,
  goodInput,
  hasWork,
  initialDraft,
  photoType,
  planInput,
  serviceInput,
  sessionInput,
  type CreateDraft,
  type CreateKind,
  type CreateSummary,
  type DraftField,
} from "./create-model";

const KIND_ICON: Record<CreateKind, GlyphName> = {
  session: "schedule",
  service: "lesson",
  good: "ball",
  plan: "member-card",
};

const KIND_TITLE: Record<CreateKind, string> = {
  session: "New session",
  service: "New service",
  good: "New good",
  plan: "New plan",
};

const WIDE = 760;
const PAGE_WIDTH = 640;
const WIDE_PAGE_WIDTH = 1040;

type Problem =
  | { readonly kind: "preview" }
  | { readonly kind: "photo"; readonly source: "camera" | "library" }
  | { readonly kind: "failed"; readonly failure: Failure };

export function CreateScreen({
  onClose,
  onCreated,
  onGetPaid,
  onBlockTime,
}: {
  readonly onClose: () => void;
  readonly onCreated: () => Promise<void>;
  readonly onGetPaid: () => void;
  /** Blocking time is on the Calendar; Create offers the way there. */
  readonly onBlockTime: () => void;
}) {
  const { client, mode, uploadProductImage, workspace } = useProRuntime();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const { width } = usePane();
  const venues = useMemo(() => workspace?.venues ?? [], [workspace]);
  const currency = workspace?.organization.currency ?? "USD";

  const [kind, setKind] = useState<CreateKind>();
  const [draft, setDraft] = useState<CreateDraft>(() =>
    initialDraft(new Date(), venues[0]?.id),
  );
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [createdTitle, setCreatedTitle] = useState<string>();
  const [storyOpen, setStoryOpen] = useState(false);

  const set = (patch: Partial<CreateDraft>) =>
    setDraft((current) => ({ ...current, ...patch }));

  const issues = kind ? draftIssues(kind, draft, venues.length > 0) : [];
  const issueFor = (field: DraftField) =>
    checked
      ? issues.find((issue) => issue.field === field)?.message
      : undefined;
  const summary = kind
    ? createSummary(kind, draft, { currency, venues })
    : undefined;

  const startAgain = () => {
    setKind(undefined);
    setDraft(initialDraft(new Date(), venues[0]?.id));
    setChecked(false);
    setProblem(undefined);
    setCreatedTitle(undefined);
    setStoryOpen(false);
  };

  const close = () => {
    if (createdTitle || !hasWork(draft)) {
      onClose();
      return;
    }
    Alert.alert(
      "Leave without saving?",
      "What you typed here is not saved yet.",
      [
        { text: "Keep editing", style: "cancel" },
        { text: "Leave", style: "destructive", onPress: onClose },
      ],
    );
  };

  const pickPhoto = async (source: "camera" | "library") => {
    setProblem(undefined);
    const permission =
      source === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setProblem({ kind: "photo", source });
      return;
    }
    const result =
      source === "camera"
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ["images"],
            allowsEditing: true,
            aspect: [4, 3],
            quality: 0.78,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ["images"],
            allowsMultipleSelection: true,
            selectionLimit: Math.max(1, MAX_PHOTOS - draft.photos.length),
            quality: 0.78,
          });
    if (!result.canceled)
      setDraft((current) => ({
        ...current,
        photos: addPhotos(current.photos, result.assets),
      }));
  };

  const submit = async () => {
    if (!kind) return;
    setChecked(true);
    if (issues.length) {
      haptics.refused();
      return;
    }
    if (mode !== "live" || !client) {
      setProblem({ kind: "preview" });
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      if (kind === "session") {
        let venueId = venues.length ? draft.venueId : "";
        if (!venueId) {
          const organization = workspace?.organization;
          const venue = await client.operator.createVenue.mutate({
            name: draft.newVenueName.trim(),
            locationKind: "public-location",
            environment: "outdoor",
            locality: draft.newVenueCity.trim(),
            administrativeArea: organization?.administrativeArea ?? undefined,
            postalCode: organization?.postalCode ?? undefined,
            countryCode: organization?.countryCode ?? "US",
            timezone:
              organization?.timezone ??
              Intl.DateTimeFormat().resolvedOptions().timeZone,
            temporary: true,
            idempotencyKey: Crypto.randomUUID(),
          });
          venueId = venue.id;
          // A second try after a failed session save reuses this location.
          set({ venueId });
        }
        await client.operator.createProgramSession.mutate(
          sessionInput(draft, venueId, Crypto.randomUUID()),
        );
      } else if (kind === "service") {
        await client.operator.createCatalogItem.mutate(
          serviceInput(draft, Crypto.randomUUID()),
        );
      } else if (kind === "good") {
        if (!uploadProductImage)
          throw new Error("Photos can't be uploaded from this device yet.");
        const uploaded = [];
        for (const [index, photo] of draft.photos.entries()) {
          uploaded.push(
            await uploadProductImage({
              uri: photo.uri,
              name:
                photo.fileName ?? `duna-product-${Date.now()}-${index + 1}.jpg`,
              type: photoType(photo.mimeType),
            }),
          );
        }
        await client.operator.createCatalogItem.mutate(
          goodInput(draft, uploaded, dateKey(new Date()), Crypto.randomUUID()),
        );
      } else {
        await client.operator.createCatalogItem.mutate(
          planInput(draft, Crypto.randomUUID()),
        );
      }
      haptics.confirmed(2);
      setCreatedTitle(draft.title.trim());
      await onCreated().catch(() => undefined);
    } catch (reason) {
      haptics.refused();
      setProblem({
        kind: "failed",
        failure: classifyFailure(reason, "pro.create.save"),
      });
    } finally {
      setBusy(false);
    }
  };

  const pad = {
    paddingLeft: insets.left + tokens.space["4"],
    paddingRight: insets.right + tokens.space["4"],
  };

  if (createdTitle) {
    return (
      <View
        style={[styles.fill, { backgroundColor: colors.ground }]}
        testID="create-screen"
      >
        <WindowBand
          closeTestID="create-close"
          onClose={onClose}
          title="Create"
        />
        <ScrollView
          contentContainerStyle={[
            styles.page,
            pad,
            {
              gap: tokens.space["4"],
              paddingTop: tokens.space["5"],
              paddingBottom: insets.bottom + tokens.space["5"],
            },
          ]}
        >
          <Rise>
            <Notice
              testID="create-done"
              text="It is saved privately. No one has been told. Add any final details, then publish or sell it when you are ready."
              title={`${createdTitle} is saved as a draft`}
              tone="positive"
            />
          </Rise>
          <ActionButton
            kind="primary"
            label="Done"
            onPress={onClose}
            testID="create-done-close"
          />
          <ActionButton
            icon="plus"
            label="Create another"
            onPress={startAgain}
            testID="create-another"
          />
          <ActionButton
            icon="wallet"
            label="Get paid"
            onPress={onGetPaid}
            testID="create-get-paid"
          />
        </ScrollView>
      </View>
    );
  }

  if (!kind) {
    return (
      <View
        style={[styles.fill, { backgroundColor: colors.ground }]}
        testID="create-screen"
      >
        <WindowBand
          closeTestID="create-close"
          line="Saved as a private draft until you publish it."
          onClose={close}
          title="Create"
        />
        <ScrollView
          contentContainerStyle={[
            styles.page,
            pad,
            {
              gap: tokens.space["2"],
              paddingTop: tokens.space["4"],
              paddingBottom: insets.bottom + tokens.space["5"],
            },
          ]}
        >
          {mode !== "live" ? (
            <Notice
              text="You can walk through the flow. Nothing is created."
              title="Preview"
              tone="info"
            />
          ) : null}
          {hasWork(draft) ? (
            <Notice
              action="Start again"
              onAction={startAgain}
              text="Choose a kind to carry on with what you typed."
              title="Your draft is still here"
              tone="info"
            />
          ) : null}
          {KINDS.map((option) => (
            <Row
              icon={KIND_ICON[option.kind]}
              key={option.kind}
              onPress={() => {
                setKind(option.kind);
                setChecked(false);
                setProblem(undefined);
              }}
              summary={option.line}
              testID={`create-kind-${option.kind}`}
              title={option.title}
            />
          ))}
          <Row
            icon="clock"
            onPress={onBlockTime}
            summary="Hold a court or your own time, on the Calendar."
            testID="create-block-time"
            title="Block time"
          />
        </ScrollView>
      </View>
    );
  }

  const wide = width >= WIDE;
  const summaryCard = summary ? (
    <SummaryCard
      icon={KIND_ICON[kind]}
      issues={checked ? issues.map((issue) => issue.message) : []}
      summary={summary}
    />
  ) : null;

  const form = (
    <View style={{ gap: tokens.space["4"] }}>
      {mode !== "live" ? (
        <Notice
          text="You can walk through the flow. Nothing is created."
          title="Preview"
          tone="info"
        />
      ) : null}

      <FormSection testID="create-what" title="What it is">
        {kind === "good" ? (
          <Photos
            error={issueFor("photos")}
            onAdd={(source) => void pickPhoto(source)}
            onRemove={(uri) =>
              set({ photos: draft.photos.filter((photo) => photo.uri !== uri) })
            }
            photos={draft.photos}
          />
        ) : null}
        {problem?.kind === "photo" ? (
          <Notice
            text="Turn it on for Duna Pro in Settings, then try again."
            title={
              problem.source === "camera"
                ? "Duna Pro can't use the camera"
                : "Duna Pro can't see your photos"
            }
            tone="warning"
          />
        ) : null}
        <Field
          error={issueFor("title")}
          label="Name"
          maxLength={140}
          onChangeText={(title) => set({ title })}
          placeholder={
            kind === "session"
              ? "Private lesson with John"
              : kind === "good"
                ? "Wilson Optx ball"
                : "Give it a useful name"
          }
          testID="create-title"
          value={draft.title}
        />
        <Field
          label="Short description (optional)"
          multiline
          onChangeText={(description) => set({ description })}
          placeholder="What should a player know?"
          testID="create-description"
          value={draft.description}
        />
        {kind === "session" ? (
          <Choice label="Session type">
            <ChoiceChips
              label="Session type"
              onChange={(sessionType) => set({ sessionType })}
              options={SESSION_TYPES}
              testID="create-session-type"
              value={draft.sessionType}
            />
          </Choice>
        ) : kind === "service" ? (
          <Choice label="Service type">
            <ChoiceChips
              label="Service type"
              onChange={(serviceType) => set({ serviceType })}
              options={SERVICE_TYPES}
              testID="create-service-type"
              value={draft.serviceType}
            />
          </Choice>
        ) : kind === "good" ? (
          <Choice label="Item type">
            <ChoiceChips
              label="Item type"
              onChange={(goodType) => set({ goodType })}
              options={GOOD_TYPES}
              testID="create-good-type"
              value={draft.goodType}
            />
          </Choice>
        ) : (
          <Choice label="Plan type">
            <ChoiceChips
              label="Plan type"
              onChange={(planType) => set({ planType })}
              options={PLAN_TYPES}
              testID="create-plan-type"
              value={draft.planType}
            />
          </Choice>
        )}
      </FormSection>

      {kind === "session" ? (
        <FormSection testID="create-when" title="When and where">
          {venues.length ? (
            <Choice error={issueFor("venue")} label="Location">
              <ChoiceChips
                label="Location"
                onChange={(venueId) => set({ venueId })}
                options={venues.map((venue) => ({
                  value: venue.id,
                  label: venue.name,
                }))}
                testID="create-venue"
                value={draft.venueId || null}
              />
            </Choice>
          ) : (
            <>
              <Text tone="text-2" variant="phone-meta">
                Your first location is saved with this session. You can add the
                full address later.
              </Text>
              <Field
                error={issueFor("venue")}
                label="Location name"
                onChangeText={(newVenueName) => set({ newVenueName })}
                placeholder="Main courts"
                testID="create-venue-name"
                value={draft.newVenueName}
              />
              <Field
                error={issueFor("city")}
                label="City"
                onChangeText={(newVenueCity) => set({ newVenueCity })}
                placeholder="Manhattan Beach"
                testID="create-venue-city"
                value={draft.newVenueCity}
              />
            </>
          )}
          <Field
            autoCapitalize="none"
            error={issueFor("date")}
            hint="Year-month-day."
            keyboardType="numbers-and-punctuation"
            label="Date"
            onChangeText={(sessionDate) => set({ sessionDate })}
            placeholder="2026-12-05"
            testID="create-date"
            value={draft.sessionDate}
          />
          <Choice label="Starts">
            <ChoiceChips
              label="Starts"
              onChange={(sessionHour) => set({ sessionHour })}
              options={SESSION_HOURS}
              testID="create-hour"
              value={draft.sessionHour}
            />
          </Choice>
          <Choice label="Length">
            <ChoiceChips
              label="Length"
              onChange={(duration) => set({ duration })}
              options={SESSION_LENGTHS}
              testID="create-length"
              value={draft.duration}
            />
          </Choice>
          <Field
            keyboardType="number-pad"
            label="Places"
            onChangeText={(capacity) => set({ capacity })}
            testID="create-capacity"
            value={draft.capacity}
          />
        </FormSection>
      ) : kind === "service" ? (
        <FormSection testID="create-how" title="How it works">
          <Choice label="Length">
            <ChoiceChips
              label="Length"
              onChange={(duration) => set({ duration })}
              options={SERVICE_LENGTHS}
              testID="create-length"
              value={draft.duration}
            />
          </Choice>
          <Choice label="Delivered">
            <ChoiceChips
              label="Delivered"
              onChange={(serviceDelivery) => set({ serviceDelivery })}
              options={SERVICE_DELIVERY}
              testID="create-delivery"
              value={draft.serviceDelivery}
            />
          </Choice>
          <Field
            keyboardType="number-pad"
            label="Price in credits (optional)"
            onChangeText={(serviceCredits) => set({ serviceCredits })}
            placeholder="1"
            suffix="credits"
            testID="create-credits"
            value={draft.serviceCredits}
          />
        </FormSection>
      ) : kind === "good" ? (
        <FormSection testID="create-how" title="How you'll use it">
          <ToggleRow
            line="Show a price and allow checkout."
            onChange={(forSale) => set({ forSale })}
            testID="create-for-sale"
            title="For sale"
            value={draft.forSale}
          />
          <ToggleRow
            line="Track receipts, cost, quantity and future stock."
            onChange={(trackInventory) => set({ trackInventory })}
            testID="create-track"
            title="Track inventory"
            value={draft.trackInventory}
          />
          {draft.trackInventory ? (
            <>
              <Field
                keyboardType="number-pad"
                label="Quantity received"
                onChangeText={(quantity) => set({ quantity })}
                testID="create-quantity"
                value={draft.quantity}
              />
              <Field
                keyboardType="decimal-pad"
                label="Cost per item (optional)"
                onChangeText={(unitCost) => set({ unitCost })}
                placeholder="0.00"
                suffix={currency}
                testID="create-unit-cost"
                value={draft.unitCost}
              />
            </>
          ) : null}
          <Field
            hint="Separate with commas."
            label="Colors (optional)"
            onChangeText={(goodColors) => set({ goodColors })}
            placeholder="Blue, Yellow, White"
            testID="create-colors"
            value={draft.goodColors}
          />
          <Field
            hint="Separate with commas."
            label="Sizes (optional)"
            onChangeText={(goodSizes) => set({ goodSizes })}
            placeholder="S, M, L"
            testID="create-sizes"
            value={draft.goodSizes}
          />
          <Notice
            text="First in, first out is the clearest default when receipt costs change. This is an operational suggestion, not tax advice."
            title="Costs are counted first in, first out"
            tone="info"
          />
        </FormSection>
      ) : (
        <FormSection testID="create-how" title="How it works">
          {draft.planType === "membership" ? (
            <Choice label="Renews">
              <ChoiceChips
                label="Renews"
                onChange={(planInterval) => set({ planInterval })}
                options={PLAN_INTERVALS}
                testID="create-interval"
                value={draft.planInterval}
              />
            </Choice>
          ) : null}
          {draft.planType === "credit-pack" ? (
            <Field
              keyboardType="number-pad"
              label="Credits included"
              onChangeText={(planCredits) => set({ planCredits })}
              testID="create-plan-credits"
              value={draft.planCredits}
            />
          ) : null}
          <Notice
            text={
              draft.planType === "bundle"
                ? "Save the bundle now, then choose the included services before publishing."
                : "You can add eligibility, member perks and limits before publishing."
            }
            title="Start simple"
            tone="info"
          />
        </FormSection>
      )}

      {kind !== "good" || draft.forSale ? (
        <FormSection testID="create-price" title="Price">
          <Field
            error={issueFor("price")}
            hint={
              kind === "good" ? undefined : "Leave empty to save it as free."
            }
            keyboardType="decimal-pad"
            label={
              kind === "plan" && draft.planType === "membership"
                ? `Price per ${draft.planInterval}`
                : "Price"
            }
            onChangeText={(price) => set({ price })}
            placeholder="0.00"
            suffix={currency}
            testID="create-price-field"
            value={draft.price}
          />
        </FormSection>
      ) : null}

      {kind !== "session" ? (
        <FormSection
          line="Optional. These details stay in step with HQ, the public page and Duna Player. Add only what helps someone decide."
          testID="create-story"
          title="Offer story"
        >
          {storyOpen ? (
            <>
              <Field
                label="Best for"
                onChangeText={(bestFor) => set({ bestFor })}
                placeholder="New players who want a clear next step"
                testID="create-best-for"
                value={draft.bestFor}
              />
              <Field
                hint="One per line."
                label="Highlights"
                multiline
                onChangeText={(highlights) => set({ highlights })}
                placeholder={"Personal feedback\nA clear action plan"}
                testID="create-highlights"
                value={draft.highlights}
              />
              <Field
                label="Outcome headline"
                onChangeText={(outcomeHeadline) => set({ outcomeHeadline })}
                placeholder="Leave knowing exactly what to work on"
                testID="create-outcome-headline"
                value={draft.outcomeHeadline}
              />
              <Field
                label="Outcome story"
                multiline
                onChangeText={(outcomeBody) => set({ outcomeBody })}
                placeholder="Describe the result in one short paragraph."
                testID="create-outcome-body"
                value={draft.outcomeBody}
              />
              <Field
                hint="One step per line."
                label="How it works"
                multiline
                onChangeText={(howItWorks) => set({ howItWorks })}
                placeholder={"Book a time\nMeet your coach\nGet your plan"}
                testID="create-how-it-works"
                value={draft.howItWorks}
              />
              <Field
                label="How to use it"
                multiline
                onChangeText={(redemptionNotes) => set({ redemptionNotes })}
                placeholder="What happens after purchase?"
                testID="create-redemption"
                value={draft.redemptionNotes}
              />
              <Field
                keyboardType="number-pad"
                label="Valid for"
                onChangeText={(validityDays) => set({ validityDays })}
                placeholder="30"
                suffix="days"
                testID="create-validity"
                value={draft.validityDays}
              />
              <Field
                hint="One per line: quote | name | context. Only real words from real customers."
                label="Customer stories"
                multiline
                onChangeText={(testimonials) => set({ testimonials })}
                placeholder="I knew what to fix next. | Maya | Beach player"
                testID="create-testimonials"
                value={draft.testimonials}
              />
              <Field
                hint="One per line: question | answer."
                label="Questions"
                multiline
                onChangeText={(faqs) => set({ faqs })}
                placeholder="Can I reschedule? | Yes, with 24 hours notice."
                testID="create-faqs"
                value={draft.faqs}
              />
            </>
          ) : (
            <ActionButton
              icon="plus"
              label="Add the offer story"
              onPress={() => setStoryOpen(true)}
              testID="create-story-open"
            />
          )}
        </FormSection>
      ) : null}
    </View>
  );

  const failure = problem?.kind === "failed" ? problem.failure : undefined;
  const footer = (
    <View style={{ gap: tokens.space["3"] }}>
      {problem?.kind === "preview" ? (
        <Notice
          testID="create-preview-note"
          text="Sign in to a club to create it for real. What you typed is still here."
          title="Preview doesn't create anything"
          tone="info"
        />
      ) : null}
      {failure ? (
        <Notice
          testID="create-failed"
          text={
            failure.kind === "offline"
              ? "Nothing was created. What you typed is still here: try again when you have signal."
              : failure.kind === "denied"
                ? (failure.message ??
                  "Your role can't create this. Ask an owner or a manager.")
                : failure.kind === "not-configured"
                  ? "This isn't set up for your club yet. What you typed is still here."
                  : `${failure.message ?? "Nothing was created. What you typed is still here."}${failure.reference ? ` Reference ${failure.reference}.` : ""}`
          }
          title={
            failure.kind === "offline"
              ? "You're offline"
              : failure.kind === "denied"
                ? "You can't create this"
                : "That didn't save"
          }
          tone={failure.kind === "offline" ? "warning" : "danger"}
        />
      ) : null}
      <ActionButton
        busy={busy}
        hint="Saves it privately. No one is told."
        kind="primary"
        label={busy ? "Saving" : "Create draft"}
        onPress={() => void submit()}
        testID="create-submit"
      />
    </View>
  );

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="create-screen"
    >
      <WindowBand
        back={{
          to: "Create",
          onPress: () => {
            setKind(undefined);
            setProblem(undefined);
          },
        }}
        backTestID="create-back"
        closeTestID="create-close"
        onClose={close}
        title={KIND_TITLE[kind]}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.fill}
      >
        <ScrollView
          contentContainerStyle={[
            wide ? styles.widePage : styles.page,
            pad,
            {
              gap: tokens.space["4"],
              paddingTop: tokens.space["4"],
              paddingBottom: insets.bottom + tokens.space["5"],
            },
          ]}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        >
          {wide ? (
            <View style={[styles.columns, { gap: tokens.space["5"] }]}>
              <View style={styles.main}>{form}</View>
              <View style={[styles.side, { gap: tokens.space["4"] }]}>
                {summaryCard}
                {footer}
              </View>
            </View>
          ) : (
            <>
              {form}
              {summaryCard}
              {footer}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

/** A labelled group of choices, with what is missing under it. */
function Choice({
  label,
  error,
  children,
}: {
  readonly label: string;
  readonly error?: string;
  readonly children: React.ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: tokens.space["2"] }}>
      <Text variant="phone-meta" weight={600}>
        {label}
      </Text>
      {children}
      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          tone="danger"
          variant="phone-meta"
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** The live summary: what the save creates and who is told. */
function SummaryCard({
  summary,
  icon,
  issues,
}: {
  readonly summary: CreateSummary;
  readonly icon: GlyphName;
  readonly issues: readonly string[];
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      accessibilityLabel={`What will be created. ${summary.title}. ${summary.lines.join(". ")}. ${summary.told}`}
      accessibilityLiveRegion="polite"
      accessible
      style={{
        gap: tokens.space["3"],
        padding: tokens.space["4"],
        borderRadius: tokens.radius.xl,
        backgroundColor: colors["surface-sunken"],
      }}
      testID="create-summary"
    >
      <Text tone="text-2" variant="phone-meta" weight={600}>
        What will be created
      </Text>
      <View style={styles.summaryHead}>
        <Icon name={icon} size="control" />
        <Text style={styles.grow} variant="phone-heading">
          {summary.title}
        </Text>
      </View>
      <View style={{ gap: tokens.space["1"] }}>
        {summary.lines.map((line) => (
          <Text key={line} variant="phone-body">
            {line}
          </Text>
        ))}
      </View>
      <View style={styles.summaryHead}>
        <Icon name="info" size="inline" tone="text-2" />
        <Text style={styles.grow} tone="text-2" variant="phone-meta">
          {summary.told}
        </Text>
      </View>
      {issues.length ? (
        <View style={{ gap: tokens.space["1"] }} testID="create-missing">
          <Text tone="danger" variant="phone-meta" weight={600}>
            Before you save
          </Text>
          {issues.map((issue) => (
            <Text key={issue} tone="danger" variant="phone-meta">
              {issue}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Photos({
  photos,
  error,
  onAdd,
  onRemove,
}: {
  readonly photos: CreateDraft["photos"];
  readonly error?: string;
  readonly onAdd: (source: "camera" | "library") => void;
  readonly onRemove: (uri: string) => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const first = photos[0];
  return (
    <View style={{ gap: tokens.space["3"] }}>
      {first ? (
        <>
          <Image
            accessibilityLabel="Main photo"
            source={{ uri: first.uri }}
            style={[styles.photo, { borderRadius: tokens.radius.lg }]}
          />
          <View style={[styles.thumbs, { gap: tokens.space["2"] }]}>
            {photos.map((photo, index) => (
              <Pressable
                accessibilityLabel={`Remove photo ${index + 1} of ${photos.length}`}
                accessibilityRole="button"
                key={photo.uri}
                onPress={() => {
                  haptics.selection();
                  onRemove(photo.uri);
                }}
                style={styles.thumbWrap}
                testID={`create-photo-${index}`}
              >
                <Image
                  source={{ uri: photo.uri }}
                  style={[styles.thumb, { borderRadius: tokens.radius.md }]}
                />
                <View
                  style={[
                    styles.thumbRemove,
                    { backgroundColor: colors.action },
                  ]}
                >
                  <Icon name="close" size="chip" tone="on-action" />
                </View>
              </Pressable>
            ))}
          </View>
        </>
      ) : (
        <View
          style={[
            styles.photoEmpty,
            {
              borderRadius: tokens.radius.lg,
              borderColor: error ? colors.danger : colors["line-strong"],
              gap: tokens.space["2"],
            },
          ]}
        >
          <Icon name="upload" size="nav" tone="text-2" />
          <Text tone="text-2" variant="phone-body">
            Add the main photo
          </Text>
        </View>
      )}
      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          tone="danger"
          variant="phone-meta"
        >
          {error}
        </Text>
      ) : null}
      {photos.length < MAX_PHOTOS ? (
        <View style={[styles.photoActions, { gap: tokens.space["2"] }]}>
          <ActionButton
            label="Use camera"
            onPress={() => onAdd("camera")}
            style={styles.grow}
            testID="create-photo-camera"
          />
          <ActionButton
            icon="plus"
            label="Add photos"
            onPress={() => onAdd("library")}
            style={styles.grow}
            testID="create-photo-library"
          />
        </View>
      ) : (
        <Text tone="text-2" variant="phone-meta">
          Eight photos is the most an item can have.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { width: "100%", maxWidth: PAGE_WIDTH, alignSelf: "center" },
  widePage: { width: "100%", maxWidth: WIDE_PAGE_WIDTH, alignSelf: "center" },
  columns: { flexDirection: "row", alignItems: "flex-start" },
  main: { flexGrow: 3, flexShrink: 1, flexBasis: 0 },
  side: { flexGrow: 2, flexShrink: 1, flexBasis: 0 },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  summaryHead: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  photo: { width: "100%", aspectRatio: 4 / 3 },
  photoEmpty: {
    minHeight: 160,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderStyle: "dashed",
    padding: 16,
  },
  thumbs: { flexDirection: "row", flexWrap: "wrap" },
  thumbWrap: { width: 64, height: 64 },
  thumb: { width: 60, height: 60, marginTop: 4 },
  thumbRemove: {
    position: "absolute",
    top: 0,
    right: 0,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  photoActions: { flexDirection: "row", flexWrap: "wrap" },
});
