import { useState } from "react";
import { ExternalLink, UserRound } from "lucide-react";
import { useProfile, type Profile } from "../features/auth/useProfile";
import { shortKey } from "../utils/addresses";

export function profileName(pubkey: string, profile: Profile) {
  if (profile.name) return profile.name;
  return /^[a-f0-9]{64}$/.test(pubkey) ? shortKey(pubkey) : pubkey.slice(0, 16);
}

function ProfileImage({ src }: { src: string }) {
  const [status, setStatus] = useState<"loading" | "ready" | "failed">(
    "loading",
  );
  if (status === "failed") return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      data-loaded={status === "ready"}
      onLoad={() => setStatus("ready")}
      onError={() => setStatus("failed")}
    />
  );
}

export function ProfileAvatar({
  pubkey,
  profile,
  className = "",
}: {
  pubkey: string;
  profile: Profile;
  className?: string;
}) {
  const initial = profile.name ? [...profile.name][0].toLocaleUpperCase() : "";
  return (
    <span
      className={`nostr-avatar ${className}`}
      title={profileName(pubkey, profile)}
      aria-hidden="true"
    >
      {initial || <UserRound size="55%" />}
      {profile.picture && (
        <ProfileImage key={profile.picture} src={profile.picture} />
      )}
    </span>
  );
}

export function PersonName({ pubkey, you }: { pubkey: string; you?: boolean }) {
  const profile = useProfile(you ? undefined : pubkey);
  return you ? "You" : profileName(pubkey, profile);
}

export function PersonAvatar({ pubkey }: { pubkey: string }) {
  const profile = useProfile(pubkey);
  return <ProfileAvatar pubkey={pubkey} profile={profile} />;
}

export function ProfileDetails({
  pubkey,
  profile,
}: {
  pubkey: string;
  profile: Profile;
}) {
  return (
    <div className="nostr-profile">
      <div className="nostr-profile-cover">
        {profile.banner && (
          <ProfileImage key={profile.banner} src={profile.banner} />
        )}
      </div>
      <div className="nostr-profile-details">
        <ProfileAvatar
          pubkey={pubkey}
          profile={profile}
          className="nostr-avatar-large"
        />
        <h3>{profileName(pubkey, profile)}</h3>
        {profile.username && profile.username !== profile.name && (
          <p className="nostr-handle">@{profile.username}</p>
        )}
        {profile.about && <p className="nostr-bio">{profile.about}</p>}
        {(profile.website || profile.nip05) && (
          <div className="nostr-profile-meta">
            {profile.nip05 && (
              <span>
                <small>Claimed Nostr address</small>
                {profile.nip05}
              </span>
            )}
            {profile.website && (
              <a
                href={profile.website}
                target="_blank"
                rel="noopener noreferrer"
              >
                <small>Website</small>
                <span>
                  {new URL(profile.website).hostname} <ExternalLink size={13} />
                </span>
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function PersonProfile({ pubkey }: { pubkey: string }) {
  return <ProfileDetails pubkey={pubkey} profile={useProfile(pubkey)} />;
}
