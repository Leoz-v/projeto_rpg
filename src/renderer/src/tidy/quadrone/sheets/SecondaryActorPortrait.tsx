interface SecondaryActorPortraitProps {
  image?: string | null;
  name: string;
  icon: string;
}

/** Shared read-only Quadrone portrait for secondary actors and member rows. */
export function SecondaryActorPortrait({ image, name, icon }: SecondaryActorPortraitProps) {
  return (
    <div className="actor-image round secondary-actor-image">
      {image ? <img src={image} alt={name} /> : (
        <div className="portrait-placeholder" role="img" aria-label={name}><i className={icon} aria-hidden="true" /></div>
      )}
    </div>
  );
}
