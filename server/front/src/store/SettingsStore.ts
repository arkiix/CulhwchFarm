import { makeAutoObservable } from 'mobx';
import SettingsService from '../api/settingsService';
import { IParamValues, IProtocol, IValidator, IProtocolParam, ISettings } from '../models/settings';

export default class AuthStore {
    protocols = [] as IProtocol[];
    validators = [] as IValidator[];
    settings = {} as ISettings;
    protocolParams = [] as IProtocolParam[];
    protocolParamsStatus: 'loading' | 'loaded' | 'failed' = 'loading';
    private protocolParamsRequest = 0;
    updateSettingsLoading = false;

    constructor() {
        makeAutoObservable(this, {}, {'autoBind': true});
    }

    setUpdateSettingsLoading(value: boolean) {
        this.updateSettingsLoading = value;
    };

    setProtocols(protocols: IProtocol[]) {
        this.protocols = protocols;
    }

    setValidators(validators: IValidator[]) {
        this.validators = validators;
    }
    
    setSettings(settings: ISettings) {
        this.settings = settings;
    }

    setProtocolParams(protocolParams: IProtocolParam[]) {
        this.protocolParams = protocolParams;
    }

    async getProtocols(preserveDraft = false) {
        try {
            const response = await SettingsService.get_protocols();

            if (response.data.status === 'ok') {
                const protocols = response.data.protocols;
                const selectedId = this.settings.system_protocol_id;
                const previous = this.protocols.find(protocol => protocol.protocol_id === selectedId);
                const selected = protocols.find(protocol => protocol.protocol_id === selectedId);

                if (preserveDraft && previous) {
                    if (!selected) {
                        this.settings.system_protocol_id = 0;
                        this.setProtocolParams([]);
                    } else if (selected.script_hash !== previous.script_hash) {
                        await this.getProtocolParams(true);
                    }
                }

                this.setProtocols(protocols);
            }
        } catch (error: any) {
            throw error.response;
        }
    }

    async getValidators(preserveDraft = false) {
        try {
            const response = await SettingsService.get_validators();

            if (response.data.status === 'ok') {
                if (!preserveDraft) {
                    this.setValidators(response.data.validators);
                    return;
                }

                const previous = new Map(this.validators.map(validator => [validator.validator_id, validator]));
                this.setValidators(response.data.validators.map(validator => {
                    const draft = previous.get(validator.validator_id);
                    if (!draft) return validator;

                    const params = new Map(draft.validator_params.map(param => [param.validator_param_id, param]));
                    return {
                        ...validator,
                        validator_is_active: draft.validator_is_active,
                        validator_params: validator.validator_params.map(param => (
                            params.get(param.validator_param_id) ?? param
                        ))
                    };
                }));
            }
        } catch (error: any) {
            throw error.response;
        }
    }

    async getSettings() {
        try {
            const response = await SettingsService.get_settings();
            
            if (response.data.status === 'ok') {
                this.setSettings(response.data.settings);
            };
        } catch (error: any) {
            throw error.response;
        }
        await this.getProtocolParams();
    }

    async getProtocolParams(preserveDraft = false) {
        const request = ++this.protocolParamsRequest;
        const protocolId = this.settings.system_protocol_id;
        if (!protocolId) {
            this.setProtocolParams([]);
            return;
        }

        if (!preserveDraft) this.setProtocolParams([]);
        this.protocolParamsStatus = 'loading';

        try {
            const response = await SettingsService.get_protocols_params(protocolId);
            if (request !== this.protocolParamsRequest || protocolId !== this.settings.system_protocol_id) return;
            if (response?.data.status !== 'ok') throw new Error('Could not load protocol parameters');

            const draft = new Map(this.protocolParams.map(param => [param.protocol_param_id, param]));
            this.setProtocolParams(preserveDraft
                ? response.data.params.map(param => draft.get(param.protocol_param_id) ?? param)
                : response.data.params);
            this.protocolParamsStatus = 'loaded';
        } catch (error: any) {
            if (request !== this.protocolParamsRequest || protocolId !== this.settings.system_protocol_id) return;
            this.protocolParamsStatus = 'failed';
            throw error.response ?? error;
        }
    }

    async updateSettings() {
        this.setUpdateSettingsLoading(true);
        
        let paramValues = {} as IParamValues;
        for (let param of this.protocolParams) {
            paramValues[param.protocol_param_id] = param.protocol_param_value;
        }
        
        try {
            const response = await SettingsService.update_settings(this.settings, paramValues, this.validators);
            if (response?.data.status !== 'ok') throw new Error('Could not save settings');
        } finally {
            this.setUpdateSettingsLoading(false);
        }
    }
}
