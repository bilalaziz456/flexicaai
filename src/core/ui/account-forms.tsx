"use client";

/**
 * The self-service account forms — avatar, profile, discount-approval switch and
 * password. Shared by three route groups (`/account`, `/admin/account`,
 * `/clinic/settings`), which is why they live in `core/ui` rather than in any one
 * panel (ADR-019).
 *
 * The actions they call live in `core/account/actions.ts`, NOT in `app/account`.
 * That move is what makes this component legal: while they sat in a route group,
 * importing them here was a `core → app` edge (architecture §3), and pushing them in
 * as props instead only moved the problem — `/admin` and `/clinic` then imported from
 * `/account`, i.e. a route group used as a library, which ADR-019 holds at zero. A
 * Server Action several panels share belongs in core, the same way `endImpersonation`
 * does.
 */
import { PhoneInput } from "@/core/ui/phone-input";
import { ActionForm } from "@/core/ui/action-form";
import {
  useActionState,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { UserRound } from "lucide-react";
import {
  updateMyProfile,
  changeMyPassword,
  signOutOtherDevices,
  uploadMyAvatar,
  removeMyAvatar,
  updateMyDiscountApproval,
  type AccountActionState,
} from "@/core/account/actions";
import { SelectField } from "@/core/ui/select-field";
import { Checkbox } from "@/core/ui/checkbox";
import { Button, buttonVariants } from "@/core/ui/button";
import { cn } from "@/core/lib/utils";
import { Input } from "@/core/ui/input";
import { Label } from "@/core/ui/label";
import { PasswordInput } from "@/core/ui/password-input";
import { Toast, useActionToast } from "@/core/ui/toast";
import { STAFF_PREFIXES } from "@/core/types/auth";
import { syncChecked } from "@/core/ui/checkbox-sync";


const CROP_VIEWPORT = 256; // on-screen square crop box (px)
const CROP_OUTPUT = 512; // saved image size (px, square)
const MAX_SOURCE_BYTES = 2 * 1024 * 1024; // 2 MB source image limit
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_TYPE_ERROR = "Choose a JPG, PNG or WebP picture.";

/**
 * Avatar with an inline square CROPPER. Pick an image → drag to reposition, use the
 * slider to zoom, then Save — the visible square (shown circular, matching the
 * avatar) is drawn to a 512×512 canvas and uploaded, so every avatar is a
 * consistent square regardless of the source aspect ratio.
 */
export function AvatarForm({
  initials,
  hasAvatar,
  version,
  upload = uploadMyAvatar,
  remove = removeMyAvatar,
  imageUrl = "/api/me/avatar",
  savedMessage = "Picture updated.",
}: {
  initials: string;
  hasAvatar: boolean;
  version: string;
  /** Whose picture: defaults to the signed-in person's own. A clinic admin's staff
   *  record passes actions bound to the team member and that member's image route. */
  upload?: (prev: AccountActionState, fd: FormData) => Promise<AccountActionState>;
  remove?: () => Promise<void>;
  imageUrl?: string;
  savedMessage?: string;
}) {
  // The follow-up work happens INSIDE the action, after the upload resolves, rather
  // than in an effect watching `state.saved` for it to have happened. Closing the
  // cropper and busting the preview cache are things this submission does — not
  // facts about the world that something has to notice and react to. The effect also
  // depended on `state.saved` alone, so two uploads in a row left the flag true and
  // the second one never closed the cropper.
  const [state, formAction, pending] = useActionState<AccountActionState, FormData>(
    async (prev, fd) => {
      const res = await upload(prev, fd);
      if (res.saved) {
        resetCropper();
        setShowAvatar(true);
        setBust(Date.now());
      }
      return res;
    },
    {},
  );
  const [, startTransition] = useTransition();
  useActionToast(state, { saved: savedMessage, error: true });
  const [showAvatar, setShowAvatar] = useState(hasAvatar);
  // A local error (e.g. file too big) that isn't a server action result.
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNonce, setLocalNonce] = useState(0);
  // Cache-buster so the preview refetches immediately after a new upload.
  const [bust, setBust] = useState(0);
  const src = `${imageUrl}?v=${encodeURIComponent(version)}${bust ? `&b=${bust}` : ""}`;

  // Cropper state (only while an image is selected).
  const [imgSrc, setImgSrc] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const coverScale =
    natural.w && natural.h
      ? Math.max(CROP_VIEWPORT / natural.w, CROP_VIEWPORT / natural.h)
      : 1;
  const scale = coverScale * zoom;
  const imgW = natural.w * scale;
  const imgH = natural.h * scale;

  // Keeps the image covering the crop square: the offset may never expose an edge.
  // Takes the dimensions so it can be applied to a zoom that has not rendered yet.
  const clamp = (o: { x: number; y: number }, w = imgW, h = imgH) => ({
    x: Math.min(0, Math.max(CROP_VIEWPORT - w, o.x)),
    y: Math.min(0, Math.max(CROP_VIEWPORT - h, o.y)),
  });

  // Zooming OUT can leave the image too small for its current offset, exposing a
  // gap. The re-clamp used to be an effect on `zoom`, which meant every drag of the
  // slider rendered once with the gap showing and again with it corrected. Doing it
  // in the handler needs the dimensions the NEW zoom implies — which is the whole
  // reason the effect existed, since it ran after the render that had them.
  function changeZoom(next: number) {
    const s = coverScale * next;
    setZoom(next);
    setOffset((o) => clamp(o, natural.w * s, natural.h * s));
  }

  function resetCropper() {
    setImgSrc((cur) => {
      if (cur) URL.revokeObjectURL(cur);
      return null;
    });
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setNatural({ w: 0, h: 0 });
  }

  function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = ""; // allow re-picking the same file later
    if (!f) return;
    // The picker's `accept` is only a filter — "All files" gets past it, and a PDF
    // then opened an empty cropper with Save greyed out and no reason given.
    if (!PHOTO_TYPES.includes(f.type)) {
      setLocalError(PHOTO_TYPE_ERROR);
      setLocalNonce((n) => n + 1);
      return;
    }
    if (f.size > MAX_SOURCE_BYTES) {
      setLocalError("Image must be under 2 MB.");
      setLocalNonce((n) => n + 1);
      return;
    }
    resetCropper();
    setImgSrc(URL.createObjectURL(f));
  }

  // A file named .jpg that is not really one (or is damaged) never loads: say so
  // instead of leaving an empty cropper.
  function onImgError() {
    resetCropper();
    setLocalError("That picture could not be opened. Choose another JPG, PNG or WebP.");
    setLocalNonce((n) => n + 1);
  }

  function onImgLoad(e: React.SyntheticEvent<HTMLImageElement>) {
    const el = e.currentTarget;
    const w = el.naturalWidth;
    const h = el.naturalHeight;
    setNatural({ w, h });
    const cs = Math.max(CROP_VIEWPORT / w, CROP_VIEWPORT / h);
    setZoom(1);
    setOffset({ x: (CROP_VIEWPORT - w * cs) / 2, y: (CROP_VIEWPORT - h * cs) / 2 });
  }

  function onPointerDown(e: React.PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!drag.current) return;
    setOffset(
      clamp({
        x: drag.current.ox + (e.clientX - drag.current.x),
        y: drag.current.oy + (e.clientY - drag.current.y),
      }),
    );
  }
  function onPointerUp() {
    drag.current = null;
  }

  function save() {
    const img = imgRef.current;
    if (!img) return;
    const canvas = document.createElement("canvas");
    canvas.width = CROP_OUTPUT;
    canvas.height = CROP_OUTPUT;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // Map the viewport square back to source-image pixels.
    const sx = -offset.x / scale;
    const sy = -offset.y / scale;
    const sSize = CROP_VIEWPORT / scale;
    ctx.drawImage(img, sx, sy, sSize, sSize, 0, 0, CROP_OUTPUT, CROP_OUTPUT);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const fd = new FormData();
        fd.append("avatar", new File([blob], "avatar.jpg", { type: "image/jpeg" }));
        // toBlob's callback is outside React's flow, so dispatch in a transition.
        startTransition(() => formAction(fd));
      },
      "image/jpeg",
      0.9,
    );
  }

  return (
    <div className="space-y-4">
      {imgSrc ? (
        <div className="space-y-3">
          <div
            className="relative touch-none overflow-hidden rounded-lg border bg-muted select-none"
            style={{ width: CROP_VIEWPORT, height: CROP_VIEWPORT, maxWidth: "100%" }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imgRef}
              src={imgSrc}
              alt=""
              onLoad={onImgLoad}
              onError={onImgError}
              draggable={false}
              className="absolute cursor-grab active:cursor-grabbing"
              style={{ width: imgW, height: imgH, left: offset.x, top: offset.y, maxWidth: "none" }}
            />
            {/* Circular guide: darkens outside the avatar circle. */}
            <div className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] ring-2 ring-white/70" />
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground">Zoom</span>
            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(e) => changeZoom(Number(e.target.value))}
              className="w-48 accent-[var(--primary)]"
              aria-label="Zoom"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Drag to reposition, zoom to fit. The circle is what patients / staff see.
          </p>

          <div className="flex items-center gap-2">
            <Button type="button" size="sm" onClick={save} disabled={pending || !natural.w}>
              {pending ? "Saving…" : "Save picture"}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={resetCropper} disabled={pending}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-muted">
            {showAvatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={src}
                alt="Profile picture"
                className="size-full object-cover"
                onError={() => setShowAvatar(false)}
              />
            ) : initials ? (
              <span className="text-lg font-semibold text-muted-foreground">{initials}</span>
            ) : (
              <UserRound className="size-8 text-muted-foreground" aria-hidden="true" />
            )}
          </div>
          <div className="space-y-2">
            {/* A file input has no styleable button of its own, so the LABEL is the
                control. Borrowing buttonVariants rather than hand-rolling it keeps it the
                same height and hover as every other secondary action — it had drifted to
                30px and an accent fill that appears nowhere else. */}
            <label className={cn(buttonVariants({ variant: "outline" }), "cursor-pointer")}>
              Choose image
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={pickFile}
                className="sr-only"
              />
            </label>
            {hasAvatar ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="ml-2"
                onClick={() =>
                  startTransition(async () => {
                    await remove();
                    setShowAvatar(false);
                    setBust(Date.now());
                  })
                }
              >
                Remove
              </Button>
            ) : null}
            <p className="text-xs text-muted-foreground">JPG, PNG or WebP, up to 2 MB.</p>
          </div>
        </div>
      )}
      <Toast message={localError} variant="error" token={localNonce} />
    </div>
  );
}

/** Edit name, title and email. */
export function ProfileForm({
  prefix,
  fullName,
  email,
  phone,
  phoneRequired = false,
  username,
  usernameNote = "Your login username can't be changed here.",
}: {
  prefix: string | null;
  fullName: string | null;
  email: string | null;
  /** Stored E.164; shown as stored. */
  phone: string | null;
  /** The super admin's team must keep one (clinics see it as their account manager's). */
  phoneRequired?: boolean;
  username: string;
  /** Who changes the username, for this viewer. Clinic staff are told to ask their
   *  clinic admin; saying that to the clinic admin, or to the super admin's team, was
   *  wrong — so the default says only that it is not changed here. */
  usernameNote?: string;
}) {
  const [state, formAction, pending] = useActionState<AccountActionState, FormData>(
    updateMyProfile,
    {},
  );
  useActionToast(state, { saved: "Profile saved.", error: true });
  // Controlled — avoids the Base UI uncontrolled-FieldControl warning on re-render.
  const [nameVal, setNameVal] = useState(fullName ?? "");
  const [emailVal, setEmailVal] = useState(email ?? "");

  return (
    <ActionForm action={formAction} state={state} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="fullName">Full name</Label>
          {/* The title is a short fixed column and the name takes the rest. It was
              `w-full`, which gave the title the whole row and squeezed the name into a
              box too narrow to show or type anything. */}
          <div className="flex gap-2">
            <SelectField
              name="prefix"
              defaultValue={prefix ?? ""}
              options={[{ value: "", label: "Title" }, ...STAFF_PREFIXES.map((p) => ({ value: p, label: p }))]}
              ariaLabel="Title"
              className="w-24 shrink-0"
            />
            <Input
              id="fullName"
              name="fullName"
              value={nameVal}
              onChange={(e) => setNameVal(e.target.value)}
              placeholder="Your full name"
              className="min-w-0 flex-1"
              required
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" value={emailVal} onChange={(e) => setEmailVal(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="phone">Contact number</Label>
          <PhoneInput
            id="phone"
            name="phone"
            defaultValue={phone ?? ""}
            required={phoneRequired}
          />
          {phoneRequired ? (
            <p className="text-xs text-muted-foreground">
              Clinics you look after see this as their account manager&apos;s number.
            </p>
          ) : null}
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-muted-foreground">Username</Label>
        <p className="text-sm">{username}</p>
        <p className="text-xs text-muted-foreground">{usernameNote}</p>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save profile"}
      </Button>
    </ActionForm>
  );
}

/**
 * A doctor's own "discounts need approval" switch (mirrors the clinic-admin control
 * on the staff page; either can change it). Saves on toggle.
 */
export function DiscountApprovalForm({
  discountNeedsApproval,
}: {
  discountNeedsApproval: boolean;
}) {
  const [state, formAction, pending] = useActionState<AccountActionState, FormData>(
    updateMyDiscountApproval,
    {},
  );
  useActionToast(state, { saved: "Setting saved.", error: true });
  const [needsApproval, setNeedsApproval] = useState(discountNeedsApproval);

  return (
    <ActionForm action={formAction} state={state} className="space-y-3">
      <input type="hidden" name="discountNeedsApproval" value={needsApproval ? "on" : ""} />
      <label className="flex min-h-6 items-center gap-2 text-sm">
        <Checkbox
          checked={needsApproval}
          ref={syncChecked(needsApproval)}
          onCheckedChange={setNeedsApproval} />
        Discounts taken from my share need my approval
      </label>
      <p className="text-xs text-muted-foreground">
        When on, a discount that reduces your earnings waits for your approval before
        it applies.
      </p>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </ActionForm>
  );
}

/** Change password (current password required). */
export function PasswordForm() {
  const [state, formAction, pending] = useActionState<AccountActionState, FormData>(
    changeMyPassword,
    {},
  );
  useActionToast(state, { saved: "Password changed.", error: true });
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.saved) formRef.current?.reset();
  }, [state.saved]);

  return (
    <ActionForm ref={formRef} action={formAction} state={state} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="currentPassword">Current password</Label>
        <PasswordInput
          id="currentPassword"
          name="currentPassword"
          autoComplete="current-password"
          required
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="password">New password</Label>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="new-password"
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirmPassword">Confirm new password</Label>
          <PasswordInput
            id="confirmPassword"
            name="confirmPassword"
            autoComplete="new-password"
            required
          />
        </div>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Change password"}
      </Button>
    </ActionForm>
  );
}

/**
 * "Sign out on all other devices" — the lost-laptop control.
 *
 * It states the COUNT before asking, because the decision depends on it: "signed in on
 * 3 other devices" when you expect one is itself the news, and "not signed in anywhere
 * else" means there is nothing to do and the button says so rather than pretending to
 * act. The password field is not ceremony — see `signOutOtherDevices` for why an
 * unattended session must not be able to lock its owner out of every other one.
 */
export function SessionsForm({ otherCount }: { otherCount: number }) {
  const [state, formAction, pending] = useActionState<AccountActionState, FormData>(
    signOutOtherDevices,
    {},
  );
  useActionToast(state, { saved: state.message ?? "Signed out other devices.", error: true });
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.saved) formRef.current?.reset();
  }, [state.saved]);

  if (otherCount === 0 && !state.saved) {
    return (
      <p className="text-sm text-muted-foreground">
        This is the only device you&rsquo;re signed in on. Nothing to sign out.
      </p>
    );
  }

  return (
    <ActionForm ref={formRef} action={formAction} state={state} className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {state.saved
          ? "This device stays signed in."
          : `You're signed in on ${otherCount} other ${otherCount === 1 ? "device" : "devices"}. Signing them out ends those sessions immediately; this one stays signed in.`}
      </p>
      {state.saved ? null : (
        <>
          <div className="space-y-2">
            <Label htmlFor="signOutPassword">Confirm your password</Label>
            <PasswordInput
              id="signOutPassword"
              name="password"
              autoComplete="current-password"
              required
            />
          </div>
          <Button type="submit" variant="destructive" disabled={pending}>
            {pending ? "Signing out…" : "Sign out other devices"}
          </Button>
        </>
      )}
    </ActionForm>
  );
}
