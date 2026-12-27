% Pressure loss in separate circular oxidizer and fuel tubes/elbows.

%% Inputs
mdot_total = 1.281;     % Total propellant mass flow: oxidizer + fuel [kg/s]
OF = 2.362;             % mdot_ox / mdot_fuel [-]

rho_lox = 1149.0;       % Oxidizer density at operating conditions [kg/m^3]
mu_lox = 201.82e-6;     % Oxidizer dynamic viscosity [Pa*s]
D_lox = 0.0127;         % Oxidizer tube INTERNAL diameter [m]

rho_fuel = 800.0;       % Fuel density at operating conditions [kg/m^3]
mu_fuel = 1.5608e-3;    % Fuel dynamic viscosity [Pa*s]
D_fuel = 0.010922;      % Fuel tube INTERNAL diameter [m]

epsilon = 15e-6;        % Surface roughness of tubes [m]

%% Inputs to be modified
%L = [0.2008, 0.0433, 0.1617];                   % Top tube length [m]
%N = 3;                  % Total elbows on top plate [-]
L = [0.0803, 0.0996, 0.0729, 0.0274, 0.0711];   % Bottom tube length [m]
N = 3;                  % Total elbows on bottom plate [-]

Cv_ball = 28;           % Flow coefficient for ball valve [-]
Cv_check = 3.2;         % Flow coefficient for check valve [-]

%% Mass flow split using O/F
mdot_fuel = mdot_total / (1 + OF);  % [kg/s]
mdot_lox = OF * mdot_fuel;          % [kg/s]

%% Velocity: v = mdot / (rho * A)
A_lox = pi * D_lox^2 / 4;           % [m^2]
A_fuel = pi * D_fuel^2 / 4;         % [m^2]

v_lox = mdot_lox / (rho_lox * A_lox);         % [m/s]
v_fuel = mdot_fuel / (rho_fuel * A_fuel);     % [m/s]

%% Reynolds number: Re = rho * v * D / mu
Re_lox = rho_lox * v_lox * D_lox / mu_lox;
Re_fuel = rho_fuel * v_fuel * D_fuel / mu_fuel;

%% Darcy friction factor: fD = 0.25 / (log(5.74 / Re^0.9))^2
fD_lox = 0.25 / (log10(epsilon / (3.7 * D_lox) + 5.74 / Re_lox^0.9))^2;
fD_fuel = 0.25 / (log10(epsilon / (3.7 * D_fuel) + 5.74 / Re_fuel^0.9))^2;

%% Darcy-Weisbach: delta_p = fD * (L/D) * (rho * v^2 / 2)
function delta_p = tube_pressure_drop(L, fD, D, rho, v)
    delta_p = fD .* (L ./ D) .* (rho .* v.^2 ./ 2);
end

delta_p_lox = tube_pressure_drop(L, fD_lox, D_lox, rho_lox, v_lox);         % [Pa]
delta_p_fuel = tube_pressure_drop(L, fD_fuel, D_fuel, rho_fuel, v_fuel);    % [Pa]

delta_p_total_lox = sum(delta_p_lox) / 6894.757;           % [psi]
delta_p_total_fuel = sum(delta_p_fuel) / 6894.757;         % [psi]

%% Darcy-Weisbach: delta_p = K * rho * v^2 / 2
function delta_p = elbow_pressure_drop(K, rho, v)
    delta_p = K .* rho .* v.^2 ./ 2;
end

K_elbow_lox = 30 * fD_lox;      % [constant found in literature]
K_elbow_fuel = 30 * fD_fuel;    % [constant found in literature]

delta_p_elbow_lox = N * elbow_pressure_drop(K_elbow_lox, rho_lox, v_lox) / 6894.757;
delta_p_elbow_fuel = N * elbow_pressure_drop(K_elbow_fuel, rho_fuel, v_fuel) / 6894.757;

%% Standard Valve Sizing Equation: delta_p = G * (Q / Cv)^2
function delta_p_psi = valve_pressure_drop(mdot, rho, Cv)
    Q_gpm = 15850.32307 * mdot ./ rho;       % [gallons/min]
    SG = rho ./ 1000;              % Liquid specific gravity

    delta_p_psi = SG .* (Q_gpm ./ Cv).^2;
end

delta_p_ball_lox = valve_pressure_drop(mdot_lox, rho_lox, Cv_ball);
delta_p_ball_fuel = valve_pressure_drop(mdot_fuel, rho_fuel, Cv_ball);
delta_p_check_lox = valve_pressure_drop(mdot_lox, rho_lox, Cv_check);
delta_p_check_fuel = valve_pressure_drop(mdot_fuel, rho_fuel, Cv_check);

%% Total Pressure Loss: sum(everything)
delta_p_system_lox = delta_p_total_lox + delta_p_elbow_lox + delta_p_ball_lox + delta_p_check_lox;
delta_p_system_fuel = delta_p_total_fuel + delta_p_elbow_fuel + delta_p_ball_fuel + delta_p_check_fuel;

%% Display results for tube
fprintf('                 Oxidizer        Fuel\n');
fprintf('Mass flow [kg/s] %12.6g %12.6g\n', mdot_lox, mdot_fuel);
fprintf('Velocity [m/s]   %12.6g %12.6g\n', v_lox, v_fuel);
fprintf('Reynolds number  %12.6g %12.6g\n', Re_lox, Re_fuel);
fprintf('Friction factor  %12.6g %12.6g\n', fD_lox, fD_fuel);
fprintf('Pressure loss tube  [psi] %12.6g %12.6g\n', delta_p_total_lox, delta_p_total_fuel);
fprintf('Pressure loss elbow [psi] %12.6g %12.6g\n', delta_p_elbow_lox, delta_p_elbow_fuel);
fprintf('Pressure loss ball [psi] %12.6g %12.6g\n', delta_p_ball_lox, delta_p_ball_fuel);
fprintf('Pressure loss check [psi] %12.6g %12.6g\n', delta_p_check_lox, delta_p_check_fuel);
fprintf('Total pressure loss [psi] %12.6g %12.6g\n', delta_p_system_lox, delta_p_system_fuel);