import { ChassisShadow, ImpactSparks } from "./car-effects";
import { CarVisual } from "./car-visual";
import { useOwnCarController, type OwnCarProps } from "./own-car-controller";

/** The player's taxi is always yellow; player colours identify remote cars. */
const TAXI_YELLOW = "#ffc000";

export function OwnCar(props: OwnCarProps) {
  const { carrying } = props;
  const { group, visual } = useOwnCarController(props);

  return (
    <>
      <ImpactSparks />
      <group ref={group}>
        <ChassisShadow />
        <group ref={visual}>
          <CarVisual color={TAXI_YELLOW} carrying={carrying} own />
        </group>
      </group>
    </>
  );
}
