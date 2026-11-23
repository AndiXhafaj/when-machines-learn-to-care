 When-machines-learn-to-care

I started this project with a simple question: what if our bodies could tell us something before we even noticed it? Using BITalino sensors (like  ECG measures the electrical activity of the heart. It helps us understand heart rate, heart rhythm, and changes in heart activity over time. ,EDA measures changes in the skin's electrical conductivity, mainly caused by sweat gland activity. These changes can be influenced by the body's activation or arousal). Our AI system analyses EDA patterns to identify changes over time and compare them with the user's normal baseline., I collect signals like heart activity and skin responses. Then, with AI, I analyse these signals, learn what is normal for each person, and detect unusual changes. But my goal isn't to diagnose diseases; it's to understand what these changes might mean. Because sometimes, **our bodies tell a story before we even realise it.**

<img width="2000" height="1125" alt="image" src="https://github.com/user-attachments/assets/ee5aeda9-e553-4d4a-a503-4944b51992e7" />#

<img width="800" height="450" alt="image" src="https://github.com/user-attachments/assets/0d647ab8-a8ef-42c0-a12f-0dcf9a7150f3" />

<img width="800" height="450" alt="image" src="https://github.com/user-attachments/assets/4412e5b0-d18b-442d-a615-f5afa7fb5f92" />


BITalino is a low-cost, modular hardware and software platform developed by PLUX Wireless Biosignals for acquiring and analyzing physiological and biomechanical signals (biosignals). It is designed for biomedical engineering education, prototyping, research, and biofeedback applications.

Key Hardware & Features

• Sensors: Supports electromyography (EMG), electrocardiography (ECG), electrodermal activity (EDA), electroencephalography (EEG), accelerometers (ACC), light (LUX), pushbuttons (BTN), and respiration/pulse sensors.
• Actuators & Ports: Includes actuators like LEDs and buzzers, along with analog and digital input/output ports and an on-board Li-Po battery charger.
• Connectivity & Sampling: Streams data wirelessly via Bluetooth or Bluetooth Low Energy (BLE) with configurable sampling rates up to 1,000 Hz.
• Form Factors: Available as all-in-one boards, modular/plug-and-play kits (such as Plugged and Freestyle kits), and application bundles (such as MuscleBIT or PsychoBIT).

Software & Common Uses

• Software Ecosystem: Works with cross-platform tools like OpenSignals for real-time visualization and recording, as well as APIs for custom applications.
• Typical Applications: Used in human-computer interaction, psychophysiology, robotics, biomechanics, biometrics, and student lab projects.


How to run: 
Make sure that you have python 3.10+ model
Make sure the html.index and app(1).py files are all connected to each other 

After making sure that you run python on vs code or in cursor 

The most standard way to run a Python file which is app(1).py is by opening your terminal or command prompt, navigating to the file's folder, and typing python app(1).py 


Getting Started: BITalino Electroencephalography (EEG) Sensor
This article provides everything you need to know to start recording data with your BITalino Electroencephalography (EEG) sensor, sold in two different versions: UC-E6 and assembled (Fig.1).


Fig. 1: BITalino EEG sensor, UC-E6 (left) and assembled (right)versions.

You can learn more about the BITalino UC-E6 and assembled sensor in the EEG Sensor Datasheet and EEG Assembled Sensor Datasheet, respectively.

Connecting Your Sensor

If you are getting started with the BITalino EEG UC -E6 sensor version, you need to connect your sensor to one of the analog (An, where n ranges from 1 to 6) channels available in the BITalino Core (MCU+BLE/ BT +Power) unit as shown in Fig.2. You can connect either 2- or 3-lead electrode cables, depending on which sensor arrangement you use. If you want to use multiple EEGs, you should connect a 2-lead electrode cable and then add a ground cable for reference. Otherwise, the 3-lead cable will also provide the reference for your signal.


Fig. 2: How EEG UC-E6 sensor must be connected to the BITalino Core Unit.

Alternatively, you can connect your EEG UC -E6 sensor to an Arduino device. For this suggestion we advise you to read this support article.

When you start with the assembled EEG sensor version, your sensor is already connected to the electrode cable in a 3D printed housing. The EEG sensor is mounted in an electrode holder that takes into account the electrode spacing of 2 cm (see Fig. 3). This sensor version is usually combined with the Assembled BITalino Core BLE/BT or used in the NeuroBIT Application Kit, designed to explore the brain activity.

If this is your use case, you can connect your sensor to one of the available analog (An, where n ranges from 1 to 6) channels highlighted in the back of the device (Fig. 3). The reference cable, i.e. the ground cable, can be connected to any of the BITalino ports. The system automatically subtracts the reference signal from the EEG signal.


Fig. 3: Representation of the BITalino assembled version of the EEG sensor and core unit.

Placing Your Electrodes

To measure brain activity from the scalp, two possible electrode measuring techniques are possible. One is monopolar (one electrode per brain area and a reference electrode) and the other one is the bipolar setup. Our BITalino EEG sensor has a bipolar measuring setup that contains two measuring electrodes (IN + and IN-) as shown in Fig. 3. With this setup an additional reference electrode, i.e. ground cable, has to be connected and placed in a bony area.

To ensure the best conditions for high quality signal acquisitions, we recommend the following steps for your electrode placement:

Skin Preparation: Follow our Skin Preparation Tutorial to ensure best skin conditions for EEG acquisitions
Electrodes: Ensure that you are using a new pair of electrodes when using disposable electrodes or to properly clean your reusable electrodes before use
Measuring Electrodes Placement: Please the electrodes along the muscle fibre and on the muscle hill, with the electrodes being approx. 2 cm apart from each other
Reference Electrode: The reference electrode must be placed in a region of low muscular activity, optimally on a bone such as the elbow or the clavicle
The example below show how to place the electrodes to measure brain activity, using the international 10-20 system. You can put your sensor horizontally either on the FP1 or FP2 position, which are both referent to the front lobe (Fig. 4). The reference electrode is placed in a neutral region such as on a bone behind the ear.


Fig. 4: Electrode positioning to measure EEG at position FP1: Measuring pins IN+/- (left) and reference (right).

To learn more about the EEG electrode positioning and the EEG signal acquisition you can consult the following documentation:

EEG Home Guide
BITalino (r)evolution NeuroBIT Datasheet
Setting Up OpenSignals

This setup is compatible with our OpenSignals software which you can download for free.

To setup your device and sensor, enter the OpenSignals device manager by clicking on the icon highlighted below.

Access the device manager in OpenSignals (r)evolution
Access the device manager in OpenSignals (r)evolution
Click on the device panel of your device (make sure your device is turned on) and click on the READ SENSORS  icon to setup your device. After a few seconds, your sensor should be listed in the device panel with the channel port matching the port to which you connected your sensor to the biosignalsplux hub.

Activate your device for acquisition by ensure that the ENABLED button is blue (click on it if it is in grey).

Connecting Your Sensor

If you are getting started with the BITalino ECG UC-E6 sensor version, you need to connect your sensor to one of the analog (An, where n ranges from 1 to 6) channels available in the BITalino Core (MCU+BLE/ BT +Power) unit as shown in Fig.2. To acquire the signal you must connect the EMG UC-E6 sensor to the main board trough a sensor cable and the sensor to the body through a 3-lead electrode cable


Fig. 2: How ECG UC-E6 sensor must be connected to the BITalino Core Unit

Alternatively, you can connect your ECG UC -E6 sensor to an Arduino device. For this suggestion we advise you to read this support article.

When you start with the ECG assembled version, your sensor is already connected to a 3-lead electrode cable in a 3D printed housing, making the hardware set-up easier to the user. This sensor version is usually combined with the Assembled BITalino Core BLE/BT (see Fig. 3). If this is your use case, you can connect your sensor to one of the available analog (An, where n ranges from 1 to 6) channels highlighted in the back of the device (Fig. 3).


Fig 3.: Representation of how ECG assembled sensor is connected to the BITalino assembled core unit.

Placing Your Electrodes
Our ECG sensors are measured using a bipolar configuration which means that two measuring electrodes with a positive (IN+) and a negative (IN-) lead are placed on the body to measure the voltage differences with respect to a reference (REF) (see Fig.3).

To acquire an ECG signal with BITalino sensors you must follow the Einthoven leads I-III. You can learn more about the different sensor positioning in “Where should I place my Electrocardiography (ECG) electrodes?” support article.

For ensuring the best conditions for high-quality signal acquisitions we recommend the following steps for your electrode placement:

Skin Preparation: Follow our Skin Preparation Tutorial to ensure best skin conditions for ECG acquisitions
Electrodes: Ensure that you are using a new pair of electrodes when using disposable electrodes or to properly clean your reusable electrodes before use
Measuring Electrodes Placement: Place the electrodes according to Einthoven leads I-III configuration.
Reference Electrode: The reference electrode must be placed in a region of low muscular activity, optimally on a bone (see the Einthoven leads I-III triangle)
To learn more about the electrode positioning and the ECG signal acquisition you can try some of the exercises proposed in our ECG Home Guide.

Setting Up OpenSignals
This setup is compatible with our OpenSignals software which you can download for free.

To setup your device and sensor, enter the OpenSignals device manager by clicking on the icon highlighted below.

Access the device manager in OpenSignals (r)evolution
Access the device manager in OpenSignals (r)evolution
Click on the device panel of your device (make sure your device is turned on) and click on the READ SENSORS icon to setup your device. After a few seconds, your sensor should be listed in the device panel with the channel port matching the port to which you connected your sensor to the biosignalsplux hub.

Activate your device for acquisition by ensure that the ENABLED button is blue (click on it if it is in grey).


Getting Started: BITalino Electrodermal Activity (EDA) Sensor
This article provides everything you need to know to start recording data with your BITalino Electrodermal Activity (EDA) sensor, sold in two different versions: UC-E6 and assembled (Fig.1).


Fig. 1: BITalino EDA sensor, UC-E6 (left) and assembled (right)versions.

You can learn more about the BITalino UC-E6 and assembled sensor with the EDA Sensor Datasheet and EDA Assembled Sensor Datasheet, respectively.

Connecting Your Sensor

If you are getting started with the BITalino EDA sensor, UC -E6 version, you need to connect your sensor to one of the analog channels (An, where n ranges from 1 to 6) available in the BITalino Core (MCU+BLE/ BT +Power) unit as shown in Fig.2. This connection is made trough a 2-lead electrode cable to the sensor and then you can use a sensor cable to connect the sensor to the board as shown in the Fig. 2.


Fig. 2: How EDA UC-E6 sensor must be connected to the BITalino Core Unit.

Alternatively, you can connect your EDA UC -E6 sensor to an Arduino device. For this set-up we advise you to read this support article.

When you start with the BITalino EDA sensor, assembled version, your sensor is already connected to the 2-lead electrode cable in a 3D printed housing. This sensor version is usually combined with the Assembled BITalino Core BLE/BT or used in the PsychoBIT Application Kit, designed to explore psychophysiology.

If this is your use case, you can connect your sensor to one of the available analog (An, where n ranges from 1 to 6) channels highlighted in the back of the device (Fig. 3).


Fig. 3: Representation of the BITalino assembled version of the EDA sensor and core unit.

Placing Your Electrodes

The BITalino EDA sensor is designed to acquire the change of skin activity such as sweat with two measuring electrodes. For ensuring the best conditions for high-quality signal acquisitions we recommend the following steps for your electrode placement:

Skin Preparation: there is normally no need for pretreatment of the skin where active recording will take place, unless the skin is dirty. If that’s the case you can clean it lukewarm water prior to the electrode attachment. Washing with soap is not recommended because it may cause swelling of the epidermis, impacting this way the results. We also recommend some precaution in using alcohol-based solutions to clean the skin once the skin salt concentration may change. Use it only in case of the skin contain excessive oil (Source: Society for Psychophysiological Research Ad Hoc Committee on Electrodermal Measures, et al. “Publication recommendations for electrodermal measurements.” Psychophysiology 49.8 (2012): 1017-1034)
Electrodes: Ensure that you are using a new pair of electrodes when using disposable electrodes or to properly clean your reusable electrodes before use
Measuring Electrodes Placement: Place the electrodes along on the fingers or alternatively in the hand palm, e.g. on the abductor pollicis brevis.
As mentioned above, you can make the electrodes placement on the anterior side of the hand or on two adjacent hand fingers of interest (see Fig. 4).


Fig. 4: EDA Electrode position on the hand fingers

The EDA sensor’s electrode cables come with two colored sleeves to mark the positive (red sleeve) and the negative (black sleeve) (Fig. 2 and 3). The positive and the negative measuring electrodes can be positioned in either way on the fingers belly, e.g. middle phalanx.

To learn more about the EDA electrode positioning and signal acquisition you can consult the following documentation:

EDA User Manual
EDA Home Guide
Where should I place the EDA electrodes?
Setting Up OpenSignals
This setup is compatible with our OpenSignals software which you can download for free.

To setup your device and sensor, enter the OpenSignals device manager by clicking on the icon highlighted below.

Access the device manager in OpenSignals (r)evolution
Access the device manager in OpenSignals (r)evolution
Click on the device panel of your device (make sure your device is turned on) and click on the READ SENSORS  icon to setup your device. After a few seconds, your sensor should be listed in the device panel with the channel port matching the port to which you connected your sensor to the biosignalsplux hub.

Activate your device for acquisition by ensure that the ENABLED button is blue (click on it if it is in grey).





