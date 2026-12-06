CREATE TABLE "match_join_request_votes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"voter_person_id" uuid NOT NULL,
	"vote" varchar(8) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "match_join_request_vote_valid" CHECK ("match_join_request_votes"."vote" IN ('approve', 'decline'))
);
--> statement-breakpoint
CREATE TABLE "match_join_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pickup_session_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"requested_by_person_id" uuid NOT NULL,
	"status" varchar(16) DEFAULT 'requested' NOT NULL,
	"note" varchar(140),
	"rating_at_request" double precision NOT NULL,
	"rating_minimum" double precision,
	"rating_maximum" double precision,
	"decided_by" varchar(16),
	"decided_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"conversation_id" uuid,
	"message_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "match_join_request_status_valid" CHECK ("match_join_requests"."status" IN ('requested', 'approved', 'declined', 'expired', 'cancelled')),
	CONSTRAINT "match_join_request_decided_by_valid" CHECK ("match_join_requests"."decided_by" IS NULL OR "match_join_requests"."decided_by" IN ('owner', 'players', 'system'))
);
--> statement-breakpoint
CREATE TABLE "open_match_courts" (
	"pickup_session_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"preferred_court_id" uuid,
	"origin" varchar(12) DEFAULT 'open' NOT NULL,
	"required_players" integer NOT NULL,
	"state" varchar(12) DEFAULT 'not-held' NOT NULL,
	"court_booking_id" uuid,
	"hold_until" timestamp with time zone,
	"ever_held" boolean DEFAULT false NOT NULL,
	"cancel_reason" varchar(12),
	"risk_notice_key" varchar(64),
	"evaluated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "open_match_court_state_valid" CHECK ("open_match_courts"."state" IN ('not-held', 'held', 'released', 'locked', 'cancelled')),
	CONSTRAINT "open_match_court_origin_valid" CHECK ("open_match_courts"."origin" IN ('open', 'private')),
	CONSTRAINT "open_match_court_required_valid" CHECK ("open_match_courts"."required_players" >= 2),
	CONSTRAINT "open_match_court_cancel_reason_valid" CHECK ("open_match_courts"."cancel_reason" IS NULL OR "open_match_courts"."cancel_reason" IN ('not-full', 'no-court')),
	CONSTRAINT "open_match_court_held_has_booking" CHECK ("open_match_courts"."state" NOT IN ('held', 'locked') OR "open_match_courts"."court_booking_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "shared_booking_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid,
	"booking_id" uuid,
	"pickup_session_id" uuid,
	"recipient_person_id" uuid,
	"participant_id" uuid,
	"join_request_id" uuid,
	"kind" varchar(32) NOT NULL,
	"dedupe_key" varchar(200) NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"scheduled_for" timestamp with time zone NOT NULL,
	"push_status" varchar(16) DEFAULT 'scheduled' NOT NULL,
	"sent_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shared_booking_notice_kind_valid" CHECK ("shared_booking_notices"."kind" IN ('share-invited', 'share-day-of', 'share-before-start', 'share-ended', 'share-final', 'share-nudge', 'share-covered', 'owner-summary', 'owner-charged', 'owner-action-required', 'owner-owed', 'owner-refunded', 'owner-waived', 'join-requested', 'join-approved', 'join-declined', 'join-expired', 'court-held', 'court-released', 'court-at-risk', 'court-locked', 'match-cancelled')),
	CONSTRAINT "shared_booking_notice_push_status_valid" CHECK ("shared_booking_notices"."push_status" IN ('scheduled', 'queued', 'sending', 'sent', 'in-app', 'not-configured', 'no-device', 'skipped', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "shared_booking_settings" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"shared_payment_enabled" boolean DEFAULT true NOT NULL,
	"grace_hours" integer DEFAULT 48 NOT NULL,
	"half_hold_hours" integer DEFAULT 12 NOT NULL,
	"last_seat_hold_hours" integer DEFAULT 4 NOT NULL,
	"auto_cancel_hours" integer DEFAULT 1 NOT NULL,
	"updated_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shared_booking_settings_ranges" CHECK ("shared_booking_settings"."grace_hours" BETWEEN 1 AND 168 AND "shared_booking_settings"."half_hold_hours" BETWEEN 2 AND 72 AND "shared_booking_settings"."last_seat_hold_hours" BETWEEN 1 AND 48 AND "shared_booking_settings"."auto_cancel_hours" BETWEEN 1 AND 24 AND "shared_booking_settings"."half_hold_hours" >= "shared_booking_settings"."last_seat_hold_hours" AND "shared_booking_settings"."last_seat_hold_hours" >= "shared_booking_settings"."auto_cancel_hours")
);
--> statement-breakpoint
CREATE TABLE "shared_booking_settlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"owner_person_id" uuid NOT NULL,
	"status" varchar(24) NOT NULL,
	"covered" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"amount_minor" integer NOT NULL,
	"charged_minor" integer DEFAULT 0 NOT NULL,
	"cap_minor" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'USD' NOT NULL,
	"order_id" uuid,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"last_failure_code" varchar(64),
	"grace_ends_at" timestamp with time zone,
	"owed_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"waived_by_person_id" uuid,
	"waive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shared_booking_settlement_status_valid" CHECK ("shared_booking_settlements"."status" IN ('charging', 'charged', 'nothing-due', 'action-required', 'owed', 'cleared', 'waived')),
	CONSTRAINT "shared_booking_settlement_within_cap" CHECK ("shared_booking_settlements"."amount_minor" >= 0 AND "shared_booking_settlements"."amount_minor" <= "shared_booking_settlements"."cap_minor" AND "shared_booking_settlements"."charged_minor" >= 0 AND "shared_booking_settlements"."charged_minor" <= "shared_booking_settlements"."cap_minor"),
	CONSTRAINT "shared_booking_settlement_waiver_valid" CHECK ("shared_booking_settlements"."status" <> 'waived' OR ("shared_booking_settlements"."waive_reason" IS NOT NULL AND length(btrim("shared_booking_settlements"."waive_reason")) >= 3))
);
--> statement-breakpoint
CREATE TABLE "shared_booking_terms" (
	"booking_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"owner_person_id" uuid NOT NULL,
	"rule" varchar(24) DEFAULT 'owner-guarantee' NOT NULL,
	"share_deadline_at" timestamp with time zone NOT NULL,
	"late_pay_until" timestamp with time zone NOT NULL,
	"consent_text" text NOT NULL,
	"consent_text_hash" varchar(128) NOT NULL,
	"cap_minor" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'USD' NOT NULL,
	"accepted_at" timestamp with time zone NOT NULL,
	"accepted_by_person_id" uuid NOT NULL,
	"ip_address" varchar(64),
	"grace_hours" integer DEFAULT 48 NOT NULL,
	"opened_to_public_at" timestamp with time zone,
	"nudged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shared_booking_terms_rule_valid" CHECK ("shared_booking_terms"."rule" IN ('owner-guarantee')),
	CONSTRAINT "shared_booking_terms_cap_valid" CHECK ("shared_booking_terms"."cap_minor" >= 0),
	CONSTRAINT "shared_booking_terms_window_valid" CHECK ("shared_booking_terms"."late_pay_until" >= "shared_booking_terms"."share_deadline_at")
);
--> statement-breakpoint
ALTER TABLE "match_join_request_votes" ADD CONSTRAINT "match_join_request_votes_request_id_match_join_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."match_join_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_join_request_votes" ADD CONSTRAINT "match_join_request_votes_voter_person_id_people_id_fk" FOREIGN KEY ("voter_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_join_requests" ADD CONSTRAINT "match_join_requests_pickup_session_id_pickup_sessions_id_fk" FOREIGN KEY ("pickup_session_id") REFERENCES "public"."pickup_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_join_requests" ADD CONSTRAINT "match_join_requests_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_join_requests" ADD CONSTRAINT "match_join_requests_requested_by_person_id_people_id_fk" FOREIGN KEY ("requested_by_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_match_courts" ADD CONSTRAINT "open_match_courts_pickup_session_id_pickup_sessions_id_fk" FOREIGN KEY ("pickup_session_id") REFERENCES "public"."pickup_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_match_courts" ADD CONSTRAINT "open_match_courts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_match_courts" ADD CONSTRAINT "open_match_courts_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_match_courts" ADD CONSTRAINT "open_match_courts_preferred_court_id_courts_id_fk" FOREIGN KEY ("preferred_court_id") REFERENCES "public"."courts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_match_courts" ADD CONSTRAINT "open_match_courts_court_booking_id_court_bookings_id_fk" FOREIGN KEY ("court_booking_id") REFERENCES "public"."court_bookings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_notices" ADD CONSTRAINT "shared_booking_notices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_notices" ADD CONSTRAINT "shared_booking_notices_booking_id_court_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."court_bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_notices" ADD CONSTRAINT "shared_booking_notices_pickup_session_id_pickup_sessions_id_fk" FOREIGN KEY ("pickup_session_id") REFERENCES "public"."pickup_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_notices" ADD CONSTRAINT "shared_booking_notices_recipient_person_id_people_id_fk" FOREIGN KEY ("recipient_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_settings" ADD CONSTRAINT "shared_booking_settings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_settings" ADD CONSTRAINT "shared_booking_settings_updated_by_person_id_people_id_fk" FOREIGN KEY ("updated_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_settlements" ADD CONSTRAINT "shared_booking_settlements_booking_id_court_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."court_bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_settlements" ADD CONSTRAINT "shared_booking_settlements_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_settlements" ADD CONSTRAINT "shared_booking_settlements_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_settlements" ADD CONSTRAINT "shared_booking_settlements_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_settlements" ADD CONSTRAINT "shared_booking_settlements_waived_by_person_id_people_id_fk" FOREIGN KEY ("waived_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_terms" ADD CONSTRAINT "shared_booking_terms_booking_id_court_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."court_bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_terms" ADD CONSTRAINT "shared_booking_terms_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_terms" ADD CONSTRAINT "shared_booking_terms_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_booking_terms" ADD CONSTRAINT "shared_booking_terms_accepted_by_person_id_people_id_fk" FOREIGN KEY ("accepted_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "match_join_request_vote_unique" ON "match_join_request_votes" USING btree ("request_id","voter_person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "match_join_request_person_unique" ON "match_join_requests" USING btree ("pickup_session_id","person_id");--> statement-breakpoint
CREATE INDEX "match_join_request_open_idx" ON "match_join_requests" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "open_match_court_state_idx" ON "open_match_courts" USING btree ("state");--> statement-breakpoint
CREATE UNIQUE INDEX "shared_booking_notice_dedupe_unique" ON "shared_booking_notices" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "shared_booking_notice_recipient_idx" ON "shared_booking_notices" USING btree ("recipient_person_id","scheduled_for");--> statement-breakpoint
CREATE INDEX "shared_booking_notice_due_idx" ON "shared_booking_notices" USING btree ("push_status","scheduled_for");--> statement-breakpoint
CREATE INDEX "shared_booking_notice_booking_idx" ON "shared_booking_notices" USING btree ("booking_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shared_booking_settlement_booking_unique" ON "shared_booking_settlements" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "shared_booking_settlement_owner_idx" ON "shared_booking_settlements" USING btree ("owner_person_id","organization_id","status");--> statement-breakpoint
CREATE INDEX "shared_booking_settlement_open_idx" ON "shared_booking_settlements" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "shared_booking_terms_deadline_idx" ON "shared_booking_terms" USING btree ("share_deadline_at");--> statement-breakpoint
CREATE INDEX "shared_booking_terms_owner_idx" ON "shared_booking_terms" USING btree ("owner_person_id","organization_id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "duna_project_order_payment"(
  p_order_id uuid,
  p_payment_intent_id text,
  p_charge_id text,
  p_paid_at timestamptz,
  p_trace_id text
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_order orders%ROWTYPE;
  v_registration registrations%ROWTYPE;
  v_pickup_participant_count integer := 0;
  v_court_booking court_bookings%ROWTYPE;
  v_booking_participant court_booking_participants%ROWTYPE;
  v_ticket_count integer := 0;
  v_pending_ticket_count integer := 0;
  v_funded_amount integer := 0;
  v_paid_participants integer := 0;
  v_terms shared_booking_terms%ROWTYPE;
  v_owner_share boolean := false;
  v_invited_share boolean := false;
BEGIN
  SELECT o.*
    INTO v_order
    FROM orders AS o
   WHERE o.id = p_order_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'order_not_found';
  END IF;

  IF v_order.status = 'paid' THEN
    RETURN 'paid';
  END IF;

  IF v_order.status NOT IN ('draft', 'pending') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'order_not_payable';
  END IF;

  SELECT cb.*
    INTO v_court_booking
    FROM court_bookings AS cb
   WHERE cb.order_id = p_order_id
   FOR UPDATE;

  IF v_court_booking.id IS NULL THEN
    SELECT cbp.*
      INTO v_booking_participant
      FROM court_booking_participants AS cbp
     WHERE cbp.order_id = p_order_id
     FOR UPDATE;

    IF v_booking_participant.id IS NOT NULL THEN
      SELECT cb.*
        INTO v_court_booking
        FROM court_bookings AS cb
       WHERE cb.id = v_booking_participant.booking_id
       FOR UPDATE;
    END IF;
  END IF;

  -- Shared bookings under the owner guarantee (shared_booking_terms): the
  -- owner's own share confirms the court at once; an invited player's share
  -- is accepted while the booking is confirmed, until the late window ends.
  -- A split booking without terms keeps the rule it was made under.
  IF v_court_booking.id IS NOT NULL AND v_booking_participant.id IS NOT NULL THEN
    SELECT t.*
      INTO v_terms
      FROM shared_booking_terms AS t
     WHERE t.booking_id = v_court_booking.id;
    v_owner_share := v_terms.booking_id IS NOT NULL
      AND v_booking_participant.role = 'organizer';
    v_invited_share := v_terms.booking_id IS NOT NULL
      AND v_booking_participant.role <> 'organizer';
  END IF;

  IF v_invited_share THEN
    IF v_court_booking.status <> 'confirmed'
       OR p_paid_at > v_terms.late_pay_until THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'court_booking_hold_expired';
    END IF;
  ELSIF v_court_booking.id IS NOT NULL
     AND (
       v_court_booking.status <> 'held'
       OR v_court_booking.hold_expires_at IS NULL
       OR v_court_booking.hold_expires_at < p_paid_at
     ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'court_booking_hold_expired';
  END IF;

  UPDATE orders
     SET status = 'paid',
         stripe_payment_intent_id = p_payment_intent_id,
         updated_at = p_paid_at
   WHERE id = p_order_id;

  INSERT INTO payments (
    order_id,
    method,
    amount_minor,
    currency,
    stripe_charge_id,
    status,
    created_at,
    updated_at
  )
  VALUES (
    p_order_id,
    'stripe-checkout',
    v_order.total_minor,
    v_order.currency,
    p_charge_id,
    'succeeded',
    p_paid_at,
    p_paid_at
  )
  ON CONFLICT ("stripe_charge_id") DO NOTHING;

  UPDATE registrations
     SET status = 'confirmed',
         hold_expires_at = NULL,
         updated_at = p_paid_at
   WHERE order_id = p_order_id
     AND status = 'pending'
  RETURNING * INTO v_registration;

  UPDATE pickup_participants
     SET status = 'confirmed',
         hold_expires_at = NULL,
         updated_at = p_paid_at
   WHERE order_id = p_order_id
     AND status = 'pending';
  GET DIAGNOSTICS v_pickup_participant_count = ROW_COUNT;

  IF v_booking_participant.id IS NOT NULL THEN
    UPDATE court_booking_participants
       SET status = 'paid',
           paid_at = p_paid_at,
           accepted_at = COALESCE(accepted_at, p_paid_at),
           updated_at = p_paid_at
     WHERE id = v_booking_participant.id;

    SELECT
      COALESCE(sum(cbp.share_amount_minor), 0)::integer,
      count(*)::integer
      INTO v_funded_amount, v_paid_participants
      FROM court_booking_participants AS cbp
     WHERE cbp.booking_id = v_court_booking.id
       AND cbp.status = 'paid';

    UPDATE court_bookings
       SET funded_amount_minor = CASE
             -- After the deadline the owner may already have covered the
             -- unpaid shares; a late share never lowers what is funded.
             WHEN v_terms.booking_id IS NOT NULL
               THEN GREATEST(funded_amount_minor, LEAST(total_amount_minor, v_funded_amount))
             ELSE LEAST(total_amount_minor, v_funded_amount)
           END,
           status = CASE
             WHEN v_owner_share THEN 'confirmed'::booking_status
             WHEN v_invited_share THEN status
             WHEN v_funded_amount >= total_amount_minor
              AND v_paid_participants >= participant_target
               THEN 'confirmed'::booking_status
             ELSE status
           END,
           hold_expires_at = CASE
             WHEN v_owner_share THEN NULL
             WHEN v_invited_share THEN hold_expires_at
             WHEN v_funded_amount >= total_amount_minor
              AND v_paid_participants >= participant_target
               THEN NULL
             ELSE hold_expires_at
           END,
           updated_at = p_paid_at
     WHERE id = v_court_booking.id
     RETURNING * INTO v_court_booking;
  ELSE
    UPDATE court_bookings
       SET status = 'confirmed',
           funded_amount_minor = total_amount_minor,
           hold_expires_at = NULL,
           updated_at = p_paid_at
     WHERE order_id = p_order_id
       AND status = 'held'
    RETURNING * INTO v_court_booking;

    IF v_court_booking.id IS NOT NULL THEN
      UPDATE court_booking_participants
         SET status = CASE
               WHEN role = 'organizer' THEN 'paid'
               WHEN NOT v_court_booking.create_match
                AND status IN ('invited', 'accepted') THEN 'accepted'
               ELSE status
             END,
             paid_at = CASE
               WHEN role = 'organizer' THEN p_paid_at
               ELSE paid_at
             END,
             updated_at = p_paid_at
       WHERE booking_id = v_court_booking.id;
    END IF;
  END IF;

  UPDATE tickets AS t
     SET status = 'issued',
         updated_at = p_paid_at
    FROM ticket_types AS tt
   WHERE t.order_id = p_order_id
     AND t.status = 'held'
     AND t.ticket_type_id = tt.id
     AND NOT tt.approval_required;
  GET DIAGNOSTICS v_ticket_count = ROW_COUNT;

  SELECT count(*)::integer
    INTO v_pending_ticket_count
    FROM tickets AS t
    JOIN ticket_types AS tt ON tt.id = t.ticket_type_id
   WHERE t.order_id = p_order_id
     AND t.status = 'held'
     AND tt.approval_required;

  INSERT INTO audit_log (
    organization_id,
    actor_type,
    action,
    entity_type,
    entity_id,
    reason,
    trace_id,
    created_at
  )
  VALUES (
    v_order.organization_id,
    'system',
    'order.payment_succeeded',
    'order',
    v_order.id::text,
    CASE
      WHEN v_registration.id IS NOT NULL
        THEN 'Stripe payment projected and the held registration was confirmed.'
      WHEN v_pickup_participant_count > 0
        THEN 'Stripe payment projected and the held pickup places were confirmed.'
      WHEN v_owner_share
        THEN 'Stripe payment projected; the owner''s share confirmed the shared court booking under the owner guarantee.'
      WHEN v_invited_share
        THEN 'Stripe payment projected to an invited player''s share of a shared court booking.'
      WHEN v_booking_participant.id IS NOT NULL
       AND v_court_booking.status = 'confirmed'
        THEN 'Stripe payment projected and the final participant share confirmed the court booking.'
      WHEN v_booking_participant.id IS NOT NULL
        THEN 'Stripe payment projected to a participant share while the court remains held.'
      WHEN v_court_booking.id IS NOT NULL
        THEN 'Stripe payment projected and the held court booking was confirmed.'
      WHEN v_pending_ticket_count > 0
        THEN 'Stripe payment projected and the held event tickets await operator approval.'
      WHEN v_ticket_count > 0
        THEN 'Stripe payment projected and the held event tickets were issued.'
      ELSE 'Stripe payment projected to the order ledger.'
    END,
    p_trace_id,
    p_paid_at
  );

  RETURN 'paid';
END;
$function$;
