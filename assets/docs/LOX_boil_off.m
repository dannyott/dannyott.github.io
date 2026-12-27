%% LOX boil off from exterior natural convection around a vertical cyliner at 600 psia

%% Inputs to be modified
D = 0.2192;         % Outside diameter of tank [m]       
H = 0.8128;         % Height of tank [m]
T_air = 40;         % Worst case temperature at FAR [℃]
T_lox = -123.64;    % Boiling point temperature of LOX [℃]

T_film = (T_air + T_lox) / 2 + 273.15;  % [K]
delta_T = T_air - T_lox;                % [℃]

rho_gox = 45.224;    % Density of gaseoux O2 [kg/m^3]

%% Air properties at the film temperature (to be modified)
mu_air = 1.50e-5;   % Dynamic viscosity [Pa*s]
cp_air = 1005;      % Specific heat [J/(kg*K)]
k_air = 0.02107;    % Thermal conductivity [W/(m*K)]
nu_air = 9.84e-6;   % Kinematic viscosity [m^2/s]

h_f = -271.1;       % Enthalpy of liquid [J/mol]
h_g = 2366.65;      % Enthalpy of vapor [J/mol]
O_mass = 0.031998;  % Mass of O2 [kg/mol]

%% Characteristic length and thermal expansion coefficient

L = [H; D / 4; D / 4];                          % [m]
beta = 1 ./ [T_air + 273.15; T_film; T_film];   % [K^-1]

%% Prandtl number, Grashof number, and Rayleigh number calculations
% See powerpoint for more details
Pr = repmat(mu_air * cp_air / k_air, 3, 1);               
Gr = 9.81 .* beta .* abs(delta_T) .* L.^3 ./ nu_air^2;     
Ra = Gr .* Pr;                                            

%% Convection heat transfer coefficient approximation
% See powerpoint for more details
% Ensure that criteria are met for Ra and Gr
h_wall = k_air / L(1) * (0.825 + 0.387 * Ra(1)^(1/6) / (1 + (0.492 / Pr(1))^(9/16))^(8/27))^2; % Vertical cylinder
h_top = k_air / L(2) * 0.27 * Ra(2)^(1/4); % Upward-facing cold top 
h_bot = k_air / L(3) * 0.54 * Ra(3)^(1/4); % Downward-facing cold bottom

h = [h_wall; h_top; h_bot];

%% Newton's law of cooling calculation
A_side = pi * D * H;
A_cap = pi * D^2 / 4;

Q_wall = h(1) * A_side * delta_T;
Q_top = h(2) * A_cap * delta_T;
Q_bot = h(3) * A_cap * delta_T;

Q_tot = Q_wall + Q_top + Q_bot;

%% Mass and volumetric flow rate calculation for latent heat transfer

h_fg = (h_g - h_f) / O_mass;            % [J/kg]
boil_off = Q_tot / h_fg;                % [kg/s]
boil_off_volume = boil_off / rho_gox;   % [m^3/s]

%% Output
fprintf('                             Wall          Top       Bottom\n');
fprintf('Characteristic length [m] %12.6g %12.6g %12.6g\n', L);
fprintf('Prandtl number            %12.6g %12.6g %12.6g\n', Pr);
fprintf('Grashof number            %12.6g %12.6g %12.6g\n', Gr);
fprintf('Rayleigh number           %12.6g %12.6g %12.6g\n', Ra);
fprintf('Convection h [W/(m^2 K)]  %12.6g %12.6g %12.6g\n', h);
fprintf('Heat flow [W]             %12.6g %12.6g %12.6g\n', Q_wall, Q_top, Q_bot);
fprintf('\nTotal heat flow [W]       %12.6g\n', Q_tot);
fprintf('Latent heat [J/kg]        %12.6g\n', h_fg);
fprintf('Boil-off [kg/s]           %12.6g\n', boil_off);
fprintf('Boil-off [m^3/s]          %12.6g\n', boil_off_volume);
