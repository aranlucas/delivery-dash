import { ChassisShadow, ImpactSparks } from "./car-effects";
import { CarVisual } from "./car-visual";
import { useOwnCarController, type OwnCarProps } from "./own-car-controller";

export function OwnCar(props: OwnCarProps) {
  const { color, carrying } = props;
  const { group, visual } = useOwnCarController(props);

  return (
    <>
      <ImpactSparks />
      <group ref={group}>
        <ChassisShadow />
        <group ref={visual}>
          <CarVisual color={color} carrying={carrying} own />
        </group>
      </group>
    </>
  );
}
