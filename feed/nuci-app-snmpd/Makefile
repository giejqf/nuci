# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=snmpd
NUCI_APP_TITLE:=NuCI app: Net-SNMP daemon (snmpd)
NUCI_APP_DEPENDS:=+snmpd
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
